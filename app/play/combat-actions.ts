"use server";

// Azioni del giocatore in combattimento (telefono): iniziativa, fine turno, risorse del turno, attacchi.

import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { getPool } from "@/lib/db/pool";
import { playerCharacterIds } from "@/lib/live/access";
import { DiceError, criticalFormula, d20Formula, manualRoll, roll, type RollResult } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import { DAMAGE_TYPES, exhaustionD20Penalty } from "@/lib/rules/dnd5e/core";
import { mutateCharacter, saveRoll } from "@/lib/sheets/server";
import { randomUUID } from "node:crypto";
import { checkSpellTargets, createArea, createTargetedEffect } from "@/lib/combat/area-server";
import { checkDistribution, spellUnitFormula } from "@/lib/combat/spell";
import { areaDamageFormula } from "@/lib/combat/area";
import { ABILITY_LABEL } from "@/lib/rules/dnd5e/core";
import { CombatError, advanceTurn, characterAttackOptions, mutateCombat } from "@/lib/combat/server";
import { attacksLeft, cellMetres, checkRange, combineMode, suggestHit, tokenDistanceCells } from "@/lib/combat/attack";
import { damageMultiplier, type DamageType } from "@/lib/combat/rules";
import { loadMap } from "@/lib/live/state";
import { computeVision, isVisible } from "@/lib/maps/geometry";
import { asUnit, effectiveScale, formatDistance } from "@/lib/maps/scale";
import type { CombatResult } from "@/lib/combat/types";

const uuid = z.uuid();

class Forbidden extends Error {}

async function guard<T>(task: () => Promise<T>): Promise<CombatResult<T>> {
  try {
    return { ok: true, data: await task() };
  } catch (err) {
    if (err instanceof Forbidden || err instanceof CombatError || err instanceof DiceError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof z.ZodError) return { ok: false, error: "Dati non validi." };
    console.error("[combat] errore", err);
    return { ok: false, error: "Errore del server: riprova." };
  }
}

/** Il partecipante è un personaggio del giocatore. */
async function myCombatant(campaignId: string, combatantId: string) {
  uuid.parse(campaignId);
  uuid.parse(combatantId);
  const user = await getCurrentUser();
  if (!user) throw new Forbidden("Non autenticato.");
  const mine = await playerCharacterIds(user.id, campaignId);
  const { rows } = await getPool().query<{ combat_id: string; character_id: string | null }>(
    "select combat_id, character_id from combatants where id = $1 and campaign_id = $2",
    [combatantId, campaignId],
  );
  const c = rows[0];
  if (!c || !c.character_id || !mine.includes(c.character_id)) throw new Forbidden("Non è un tuo personaggio.");
  return { user, combatId: c.combat_id, characterId: c.character_id };
}

/** Tira l'iniziativa (o registra il dado fisico: `die` = risultato del d20). */
export async function rollMyInitiative(
  campaignId: string,
  combatantId: string,
  die?: number | null,
): Promise<CombatResult<{ total: number }>> {
  return guard(async () => {
    const d = z.number().int().min(1).max(20).nullable().optional().parse(die);
    const { user, combatId, characterId } = await myCombatant(campaignId, combatantId);
    let result: RollResult | null = null;
    await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (me.initiative != null) throw new CombatError("Hai già l'iniziativa: chiedi al DM se va corretta.");
      const { rows } = await tx.client.query<{ initiative_bonus: number; exhaustion: number }>(
        "select initiative_bonus, exhaustion from characters where id = $1",
        [characterId],
      );
      const bonus = rows[0] ? rows[0].initiative_bonus - exhaustionD20Penalty(rows[0].exhaustion) : me.initiative_bonus;
      const formula = d20Formula(bonus);
      result = d == null ? roll(formula, cryptoRng) : manualRoll(formula, d);
      await tx.client.query("update combatants set initiative = $2, initiative_bonus = $3 where id = $1", [
        me.id,
        result.total,
        bonus,
      ]);
      tx.log({ kind: "initiative", text: `Iniziativa ${me.name}: ${result.total}`, public: true });
    });
    const r = result as RollResult | null;
    if (!r) throw new CombatError("Tiro non riuscito.");
    await saveRoll({ campaignId, userId: user.id, characterId, result: r, reason: "Iniziativa", visibility: "public" });
    return { total: r.total };
  });
}

/** Fine del proprio turno. */
export async function endMyTurn(campaignId: string, combatantId: string): Promise<CombatResult> {
  return guard(async () => {
    const { user, combatId } = await myCombatant(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (tx.combat.status !== "active" || tx.combat.current_turn !== me.turn_key) {
        throw new CombatError("Non è il tuo turno.");
      }
      await advanceTurn(tx, 1);
    });
    return undefined;
  });
}

const ResourceSchema = z.object({
  field: z.enum(["action_used", "bonus_used", "reaction_used", "dashed"]),
  value: z.boolean(),
});

/** Azione, azione bonus, reazione usate; Scatto (raddoppia il movimento del turno). */
export async function setMyResource(
  campaignId: string,
  combatantId: string,
  input: z.input<typeof ResourceSchema>,
): Promise<CombatResult> {
  return guard(async () => {
    const { field, value } = ResourceSchema.parse(input);
    const { user, combatId } = await myCombatant(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (field === "dashed" && tx.combat.current_turn !== me.turn_key) {
        throw new CombatError("Puoi scattare solo nel tuo turno.");
      }
      // Nome della colonna da un elenco chiuso (zod).
      await tx.client.query(`update combatants set ${field} = $2 where id = $1`, [me.id, value]);
      if (field === "dashed" && value) tx.log({ kind: "dash", text: `${me.name} scatta.`, public: true });
    });
    return undefined;
  });
}

const AttackSchema = z.object({
  attackId: z.string().min(1).max(64),
  targetId: uuid,
  mode: z.enum(["normal", "advantage", "disadvantage"]),
  /** Dadi fisici: d20 tenuto e somma dei dadi di danno (entrambi o nessuno). */
  d20: z.number().int().min(1).max(20).nullable(),
  damageDice: z.number().int().min(0).max(10_000).nullable(),
});

/**
 * Attacco a un bersaglio (Fase D). Il server rifà tutti i controlli (turno,
 * Azione, portata/gittata, visibilità), tira (o registra i dadi fisici) e lascia
 * l'attacco in attesa: è il DM a confermare Colpito/Mancato. Al giocatore non
 * torna nulla su CA o danni inflitti.
 */
export async function attackTarget(
  campaignId: string,
  combatantId: string,
  input: z.input<typeof AttackSchema>,
): Promise<CombatResult<{ longRange: boolean }>> {
  return guard(async () => {
    const data = AttackSchema.parse(input);
    if ((data.d20 == null) !== (data.damageDice == null)) {
      throw new CombatError("Con i dadi fisici inserisci sia il d20 sia i danni.");
    }
    const { user, combatId, characterId } = await myCombatant(campaignId, combatantId);

    const out = await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (tx.combat.status !== "active" || tx.combat.current_turn !== me.turn_key) throw new CombatError("Non è il tuo turno.");
      if (me.defeated) throw new CombatError("Sei fuori combattimento.");

      const target = tx.combatants.find((c) => c.id === data.targetId);
      if (!target || target.hidden || target.defeated || target.id === me.id) throw new CombatError("Bersaglio non valido.");
      if (!me.token_id || !target.token_id) throw new CombatError("Serve la pedina sulla mappa, tua e del bersaglio.");

      const opts = (await characterAttackOptions(tx.client, [characterId])).get(characterId);
      const attack = opts?.options.find((a) => a.id === data.attackId);
      if (!opts || !attack) throw new CombatError("Attacco non trovato nella scheda.");
      if (attacksLeft({ perAction: opts.perAction, used: me.attacks_used, actionUsed: me.action_used }) === 0) {
        throw new CombatError("Hai già usato la tua Azione in questo turno.");
      }
      if (attack.kind === "ranged" && attack.rangeNormal == null) {
        throw new CombatError("Imposta la gittata di questo attacco nella scheda.");
      }

      const map = await loadMap(tx.combat.map_id);
      const aTok = map?.tokens.find((t) => t.id === me.token_id);
      const tTok = map?.tokens.find((t) => t.id === target.token_id);
      if (!map || !aTok || !tTok) throw new CombatError("Pedine non trovate sulla mappa.");
      if (tTok.hidden) throw new CombatError("Bersaglio non valido.");
      const scale = effectiveScale(map.map, { distance: map.map.c_grid_distance, units: asUnit(map.map.c_grid_units) });
      const metres = tokenDistanceCells(aTok, tTok, map.map.grid_size) * cellMetres(scale);
      const range = checkRange(attack, metres);
      if (range === "out") throw new CombatError(`Fuori portata: il bersaglio è a ${formatDistance(metres, "m")}.`);
      if (aTok.vision_enabled && !isVisible(tTok, computeVision(map.map, map.walls, [aTok]))) {
        throw new CombatError("La tua pedina non vede il bersaglio.");
      }

      const mode = combineMode(data.mode, range === "long");
      const toHitFormula = d20Formula(attack.toHit, mode);
      const hit = data.d20 == null ? roll(toHitFormula, cryptoRng) : manualRoll(toHitFormula, data.d20);
      const critical = hit.natural === 20;
      const damageFormula = critical ? criticalFormula(attack.damage) : attack.damage;
      const dmg = data.damageDice == null ? roll(damageFormula, cryptoRng) : manualRoll(damageFormula, data.damageDice);
      const damageTotal = Math.max(0, dmg.total);
      const type = (DAMAGE_TYPES as readonly string[]).includes(attack.damageType) ? (attack.damageType as DamageType) : null;
      const multiplier = target.defenses ? damageMultiplier(target.defenses, type) : 1;
      const suggested = suggestHit({ total: hit.total, natural: hit.natural, ac: target.ac });

      await tx.client.query(
        `insert into combat_attacks (combat_id, campaign_id, attacker_id, target_id, user_id, round, attack_name, mode, long_range,
                                     to_hit_total, to_hit_natural, to_hit_formula, target_ac, suggested_hit, critical,
                                     damage_formula, damage_total, damage_type, multiplier, manual)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
        [
          tx.combat.id, campaignId, me.id, target.id, user.id, tx.combat.round, attack.name, mode, range === "long",
          hit.total, hit.natural, hit.formula, target.ac, suggested, critical,
          dmg.formula, damageTotal, attack.damageType, multiplier, data.d20 != null,
        ],
      );
      await tx.client.query("update combatants set attacks_used = attacks_used + 1, action_used = true where id = $1", [me.id]);

      const modeLabel = mode === "advantage" ? " con vantaggio" : mode === "disadvantage" ? " con svantaggio" : "";
      tx.log({ kind: "attack", text: `${me.name} attacca ${target.name} con ${attack.name}${modeLabel}`, public: true });
      return { hit, dmg, attackName: attack.name, targetName: target.name, longRange: range === "long" };
    });

    // Il tiro per colpire è pubblico; quello dei danni resta al DM.
    await saveRoll({
      campaignId,
      userId: user.id,
      characterId,
      result: out.hit,
      reason: `${out.attackName} → ${out.targetName}: per colpire`,
      visibility: "public",
    });
    await saveRoll({
      campaignId,
      userId: user.id,
      characterId,
      result: out.dmg,
      reason: `${out.attackName} → ${out.targetName}: danni`,
      visibility: "dm",
    });
    return { longRange: out.longRange };
  });
}

// ---------------------------------------------------------------------------
// aree d'effetto (Fase E)
// ---------------------------------------------------------------------------

const point = z.object({ x: z.number().finite(), y: z.number().finite() });

const AreaSchema = z.object({
  source: z.enum(["spell", "attack"]),
  id: z.string().min(1).max(64),
  /** Livello dello slot (incantesimi di livello 1+). */
  slotLevel: z.number().int().min(1).max(9).nullable(),
  aim: point,
  damageDice: z.number().int().min(0).max(10_000).nullable(),
  /** Pedine nell'area da non colpire. */
  exclude: z.array(z.uuid()).max(100).default([]),
});

/**
 * Crea un'area (incantesimo o attacco come il soffio): il server ricalcola forma,
 * gittata, visibilità e bersagli, scala Azione/slot e lascia l'area in attesa
 * del DM. I PG colpiti ricevono la richiesta del tiro salvezza.
 */
export async function castArea(
  campaignId: string,
  combatantId: string,
  input: z.input<typeof AreaSchema>,
): Promise<CombatResult<{ targets: number }>> {
  return guard(async () => {
    const data = AreaSchema.parse(input);
    const { user, combatId, characterId } = await myCombatant(campaignId, combatantId);

    const out = await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (tx.combat.status !== "active" || tx.combat.current_turn !== me.turn_key) throw new CombatError("Non è il tuo turno.");
      if (me.defeated) throw new CombatError("Sei fuori combattimento.");

      const opts = (await characterAttackOptions(tx.client, [characterId])).get(characterId);
      const opt = opts?.areas.find((a) => a.source === data.source && a.id === data.id);
      if (!opts || !opt) throw new CombatError("Area non trovata nella scheda.");

      // Costo: attacco dell'Azione di Attacco, Azione o Azione bonus.
      const cost = opt.source === "attack" ? "attack" : opt.castTime === "bonus" ? "bonus" : "action";
      if (cost === "attack" && attacksLeft({ perAction: opts.perAction, used: me.attacks_used, actionUsed: me.action_used }) === 0) {
        throw new CombatError("Hai già usato la tua Azione in questo turno.");
      }
      if (cost === "action" && me.action_used) throw new CombatError("Hai già usato la tua Azione in questo turno.");
      if (cost === "bonus" && me.bonus_used) throw new CombatError("Hai già usato l'Azione bonus in questo turno.");

      const slot = opt.source === "spell" ? pickSlot(opts, opt.level ?? 0, data.slotLevel) : null;
      const levelsAbove = slot ? slot.level - (opt.level ?? 0) : 0;

      const created = await createArea(tx, {
        caster: me,
        name: opt.name,
        shape: opt.shape,
        size: opt.size,
        width: opt.width,
        range: opt.range,
        save: opt.save,
        dc: opt.dc,
        damageFormula: areaDamageFormula({ damage: opt.damage, upcastDice: opt.upcastDice, levelsAbove }),
        damageType: opt.damageType,
        onSave: opt.onSave,
        aim: data.aim,
        exclude: data.exclude,
        damageDice: data.damageDice,
        checkReach: true,
        cost,
        slot,
        userId: user.id,
        condition: opt.condition,
      });

      if (cost === "attack") {
        await tx.client.query("update combatants set attacks_used = attacks_used + 1, action_used = true where id = $1", [me.id]);
      } else {
        await tx.client.query(`update combatants set ${cost === "bonus" ? "bonus_used" : "action_used"} = true where id = $1`, [me.id]);
      }
      if (opt.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [me.id, opt.name]);
      tx.touchMap();
      return { ...created, slot, name: opt.name };
    });

    if (out.slot) await spendSlot(characterId, user.id, out.slot, out.name);
    if (out.damage.formula !== "0") {
      await saveRoll({ campaignId, userId: user.id, characterId, result: out.damage, reason: `${out.name}: danni`, visibility: "dm" });
    }
    return { targets: out.targets };
  });
}

type SlotRef = { kind: "slot" | "pact"; level: number };

/**
 * Slot per un incantesimo di livello `level` (nessuno per i trucchetti): dal livello
 * dell'incantesimo in su; prima gli slot normali, poi quelli del patto.
 */
function pickSlot(
  opts: { slots: { level: number; left: number }[]; pact: { level: number; left: number } | null },
  level: number,
  requested: number | null,
): SlotRef | null {
  if (level <= 0) return null;
  const lvl = requested ?? level;
  if (lvl < level) throw new CombatError(`Serve uno slot di livello ${level} o superiore.`);
  if ((opts.slots[lvl - 1]?.left ?? 0) > 0) return { kind: "slot", level: lvl };
  if (opts.pact && opts.pact.level === lvl && opts.pact.left > 0) return { kind: "pact", level: lvl };
  throw new CombatError(`Non hai slot di livello ${lvl} disponibili.`);
}

async function spendSlot(characterId: string, userId: string, s: SlotRef, name: string) {
  await mutateCharacter(characterId, userId, (cur) => {
    const sheet = structuredClone(cur.sheet);
    if (s.kind === "pact") sheet.spellcasting.pactUsed += 1;
    else sheet.spellcasting.slotsUsed[s.level - 1] = (sheet.spellcasting.slotsUsed[s.level - 1] ?? 0) + 1;
    return { sheet, log: { kind: "slot", diff: { [`slot ${s.level}`]: { from: null, to: name } } } };
  });
}

// ---------------------------------------------------------------------------
// incantesimi su bersagli scelti (Fase F)
// ---------------------------------------------------------------------------

const SpellCastSchema = z.object({
  spellId: z.string().min(1).max(64),
  slotLevel: z.number().int().min(1).max(9).nullable(),
  /** Bersagli e raggi/dardi su ciascuno (TS e cure: 1). */
  targets: z.array(z.object({ id: z.uuid(), count: z.number().int().min(1).max(20) })).min(1).max(20),
  mode: z.enum(["normal", "advantage", "disadvantage"]).default("normal"),
  /**
   * Dadi fisici. Attacco: un d20 e una somma di danni per raggio (nell'ordine dei
   * bersagli). TS: una somma. Colpo sicuro e cura: una somma per bersaglio.
   */
  dice: z
    .object({
      d20: z.array(z.number().int().min(1).max(20)).max(20).default([]),
      damage: z.array(z.number().int().min(0).max(10_000)).max(20).default([]),
    })
    .nullable()
    .default(null),
});

/**
 * Lancia un incantesimo su bersagli scelti: attacchi (uno per raggio, come la
 * Fase D), TS, colpo sicuro o cura. Il server rifà i controlli (turno, Azione,
 * slot, gittata, visibilità, distribuzione), tira e lascia tutto in attesa del DM.
 */
export async function castSpell(
  campaignId: string,
  combatantId: string,
  input: z.input<typeof SpellCastSchema>,
): Promise<CombatResult<{ kind: string }>> {
  return guard(async () => {
    const data = SpellCastSchema.parse(input);
    const { user, combatId, characterId } = await myCombatant(campaignId, combatantId);

    const out = await mutateCombat(combatId, user.id, async (tx) => {
      const me = tx.combatants.find((c) => c.id === combatantId)!;
      if (tx.combat.status !== "active" || tx.combat.current_turn !== me.turn_key) throw new CombatError("Non è il tuo turno.");
      if (me.defeated) throw new CombatError("Sei fuori combattimento.");

      const opts = (await characterAttackOptions(tx.client, [characterId])).get(characterId);
      const opt = opts?.spells.find((x) => x.id === data.spellId);
      if (!opts || !opt) throw new CombatError("Incantesimo non trovato nella scheda.");
      if (opt.castTime === "action" && me.action_used) throw new CombatError("Hai già usato la tua Azione in questo turno.");
      if (opt.castTime === "bonus" && me.bonus_used) throw new CombatError("Hai già usato l'Azione bonus in questo turno.");

      const slot = pickSlot(opts, opt.level, data.slotLevel);
      const slotLevel = slot?.level ?? null;
      const problem = checkDistribution(opt, slotLevel, data.targets);
      if (problem) throw new CombatError(problem);

      const range =
        opt.kind === "attack" && opt.attackKind === "melee"
          ? { kind: "melee" as const, reach: Math.max(1.5, opt.range), rangeNormal: null, rangeLong: null }
          : { kind: "ranged" as const, reach: null, rangeNormal: Math.max(1.5, opt.range), rangeLong: null };
      const found = await checkSpellTargets(tx, me, data.targets.map((t) => t.id), { range, allowSelf: opt.kind === "heal" });
      const unit = spellUnitFormula(opt, slotLevel);
      const cost = opt.castTime;
      const dice = data.dice;
      const rolls: { result: RollResult; reason: string; visibility: "public" | "dm" }[] = [];

      if (opt.kind === "attack") {
        const rays = data.targets.flatMap((t) => Array.from({ length: t.count }, () => found.get(t.id)!.target));
        if (dice && (dice.d20.length !== rays.length || dice.damage.length !== rays.length)) {
          throw new CombatError("Con i dadi fisici inserisci d20 e danni di ogni raggio.");
        }
        const castId = randomUUID();
        const type = (DAMAGE_TYPES as readonly string[]).includes(opt.damageType) ? (opt.damageType as DamageType) : null;
        for (const [i, target] of rays.entries()) {
          const toHitFormula = d20Formula(opt.toHit, data.mode);
          const hit = dice ? manualRoll(toHitFormula, dice.d20[i]) : roll(toHitFormula, cryptoRng);
          const critical = hit.natural === 20;
          const base = unit || "0";
          const dmgFormula = critical ? criticalFormula(base) : base;
          const dmg = dice ? manualRoll(dmgFormula, dice.damage[i]) : roll(dmgFormula, cryptoRng);
          await tx.client.query(
            `insert into combat_attacks (combat_id, campaign_id, attacker_id, target_id, user_id, round, attack_name, mode, long_range,
                                         to_hit_total, to_hit_natural, to_hit_formula, target_ac, suggested_hit, critical,
                                         damage_formula, damage_total, damage_type, multiplier, manual,
                                         cast_id, cost, slot_kind, slot_level, condition)
             values ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
                     $20, $21, $22, $23, $24)`,
            [
              tx.combat.id, campaignId, me.id, target.id, user.id, tx.combat.round, opt.name, data.mode,
              hit.total, hit.natural, hit.formula, target.ac, suggestHit({ total: hit.total, natural: hit.natural, ac: target.ac }), critical,
              dmg.formula, Math.max(0, dmg.total), opt.damageType, target.defenses ? damageMultiplier(target.defenses, type) : 1, !!dice,
              castId, cost, slot?.kind ?? null, slot?.level ?? null, opt.condition,
            ],
          );
          const label = rays.length > 1 ? `${opt.name} (raggio ${i + 1}) → ${target.name}` : `${opt.name} → ${target.name}`;
          rolls.push({ result: hit, reason: `${label}: per colpire`, visibility: "public" });
          rolls.push({ result: dmg, reason: `${label}: danni`, visibility: "dm" });
        }
        const modeLabel = data.mode === "advantage" ? " con vantaggio" : data.mode === "disadvantage" ? " con svantaggio" : "";
        const names = data.targets.map((t) => `${found.get(t.id)!.target.name}${t.count > 1 ? ` (×${t.count})` : ""}`).join(", ");
        tx.log({ kind: "attack", text: `${me.name} lancia ${opt.name} contro ${names}${modeLabel}`, public: true });
      } else {
        const need = opt.kind === "save" ? (unit ? 1 : 0) : data.targets.length;
        if (dice && need > 0 && dice.damage.length !== need) throw new CombatError("Con i dadi fisici inserisci tutti i danni.");
        const created = await createTargetedEffect(tx, {
          kind: opt.kind,
          caster: me,
          userId: user.id,
          name: opt.name,
          save: opt.save,
          dc: opt.dc,
          unitFormula: unit,
          damageType: opt.damageType,
          onSave: opt.onSave,
          condition: opt.condition,
          picks: data.targets.map((t) => ({ target: found.get(t.id)!.target, hits: t.count })),
          dice: dice && need > 0 ? dice.damage : null,
          cost,
          slot,
        });
        for (const r of created.rolls) {
          rolls.push({
            result: r,
            reason: `${opt.name}: ${opt.kind === "heal" ? "cure" : "danni"}`,
            visibility: opt.kind === "heal" ? "public" : "dm",
          });
        }
      }

      await tx.client.query(`update combatants set ${cost === "bonus" ? "bonus_used" : "action_used"} = true where id = $1`, [me.id]);
      if (opt.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [me.id, opt.name]);
      return { slot, name: opt.name, kind: opt.kind, rolls };
    });

    if (out.slot) await spendSlot(characterId, user.id, out.slot, out.name);
    for (const r of out.rolls) {
      await saveRoll({ campaignId, userId: user.id, characterId, result: r.result, reason: r.reason, visibility: r.visibility });
    }
    return { kind: out.kind };
  });
}

/** Tiro salvezza del proprio personaggio colpito da un'area (`die` = d20 fisico). */
export async function rollMySave(campaignId: string, targetId: string, die?: number | null): Promise<CombatResult<{ success: boolean }>> {
  return guard(async () => {
    uuid.parse(campaignId);
    uuid.parse(targetId);
    const d = z.number().int().min(1).max(20).nullable().optional().parse(die);
    const { rows } = await getPool().query<{ combatant_id: string; area_id: string; combat_id: string }>(
      `select t.combatant_id, t.area_id, a.combat_id
         from combat_area_targets t join combat_areas a on a.id = t.area_id
        where t.id = $1 and a.campaign_id = $2`,
      [targetId, campaignId],
    );
    const row = rows[0];
    if (!row) throw new CombatError("Tiro salvezza non trovato.");
    const { user, characterId } = await myCombatant(campaignId, row.combatant_id);

    let result: RollResult | null = null;
    let success = false;
    let label = "";
    await mutateCombat(row.combat_id, user.id, async (tx) => {
      const { rows: r } = await tx.client.query<{ save_bonus: number; save_total: number | null; status: string; dc: number; save_ability: string; name: string }>(
        `select t.save_bonus, t.save_total, a.status, a.dc, a.save_ability, a.name
           from combat_area_targets t join combat_areas a on a.id = t.area_id
          where t.id = $1 for update of t`,
        [targetId],
      );
      const t = r[0];
      if (!t || t.status !== "pending") throw new CombatError("L'area è già stata risolta.");
      if (t.save_total != null) throw new CombatError("Hai già tirato questo tiro salvezza.");
      const formula = d20Formula(t.save_bonus);
      result = d == null ? roll(formula, cryptoRng) : manualRoll(formula, d);
      success = result.total >= t.dc;
      await tx.client.query(
        "update combat_area_targets set save_total = $2, save_natural = $3, save_source = $4, success = $5 where id = $1",
        [targetId, result.total, result.natural, d == null ? "app" : "manual", success],
      );
      const me = tx.combatants.find((c) => c.id === row.combatant_id);
      label = `TS ${ABILITY_LABEL[t.save_ability as keyof typeof ABILITY_LABEL]?.short ?? t.save_ability} contro ${t.name}`;
      tx.log({ kind: "save", text: `${me?.name ?? "?"}: ${label} ${result.total} (${success ? "riuscito" : "fallito"})`, public: true });
    });
    const r = result as RollResult | null;
    if (!r) throw new CombatError("Tiro non riuscito.");
    await saveRoll({ campaignId, userId: user.id, characterId, result: r, reason: label, visibility: "public" });
    return { success };
  });
}
