"use server";

// Azioni dei mostri dal DM (Fase G): attacchi con anteprima e Applica, tiri
// salvezza e incantesimi su bersagli scelti, "Usa" per le azioni senza
// meccanica, correzione di usi e azioni leggendarie.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import { criticalFormula, d20Formula, roll } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import { CONDITION_KEYS, DAMAGE_TYPES, conditionLabel } from "@/lib/rules/dnd5e/core";
import { saveRoll } from "@/lib/sheets/server";
import { loadMap } from "@/lib/live/state";
import { asUnit, effectiveScale, formatDistance } from "@/lib/maps/scale";
import { CombatError, combatById, loadCombatants, mutateCombat, setCombatantCondition } from "@/lib/combat/server";
import { changeHp, dm, guard, uuid } from "@/lib/combat/dm-server";
import { createTargetedEffect } from "@/lib/combat/area-server";
import { cellMetres, checkRange, combineMode, suggestHit, tokenDistanceCells, type AttackRange } from "@/lib/combat/attack";
import { concentrationDc, damageMultiplier, type DamageType } from "@/lib/combat/rules";
import type { MonsterAttackSpec, Spend } from "@/lib/combat/monster";
import { moveOf, spend } from "@/lib/combat/monster-server";
import type { CombatResult, DmCombatant } from "@/lib/combat/types";

async function combatOf(campaignId: string, combatId: string) {
  uuid.parse(combatId);
  const c = await combatById(getPool(), combatId);
  if (!c || c.campaign_id !== campaignId) throw new CombatError("Combattimento non trovato.");
  return c;
}

const ViaSchema = {
  via: z.string().min(1).max(160),
  /** Nome inglese dell'incantesimo, per le voci che ne lanciano più d'uno. */
  spell: z.string().max(80).nullable().default(null),
};

/** Nome nel registro pubblico: un partecipante nascosto resta anonimo. */
const publicName = (c: DmCombatant) => (c.hidden ? "Una creatura nascosta" : c.name);

const groupVerb = (s: Spend) => (s.group === "legendary" ? " (azione leggendaria)" : s.group === "reaction" ? " (reazione)" : "");

// ---------------------------------------------------------------------------
// attacchi: anteprima (tiri) → Applica
// ---------------------------------------------------------------------------

const RollSchema = z.object({
  attackerId: z.uuid(),
  ...ViaSchema,
  /** Un bersaglio per colpo (raggi dello stesso incantesimo: anche ripetuti). */
  targets: z.array(z.uuid()).min(1).max(20),
  mode: z.enum(["normal", "advantage", "disadvantage"]).default("normal"),
  /** Tiro per colpire visibile a tutti (proiettore e registro tiri). */
  publicRoll: z.boolean().default(false),
});

export interface StrikePreview {
  targetId: string;
  mode: "normal" | "advantage" | "disadvantage";
  toHit: { total: number; natural: number | null; formula: string };
  ac: number | null;
  suggested: boolean | null;
  critical: boolean;
  /** Danni per parte, con il moltiplicatore suggerito dalle difese del bersaglio. */
  parts: { formula: string; total: number; type: string; multiplier: 0 | 0.5 | 1 | 2 }[];
  /** Distanza in metri tra le pedine (null se manca una pedina). */
  distance: number | null;
  /** "Fuori portata", "Gittata lunga: svantaggio"… */
  rangeNote: string | null;
  condition: string | null;
}

/** Dalla specifica (anche "mischia o distanza") alla regola di portata per questa distanza. */
function rangeFor(spec: MonsterAttackSpec, metres: number): AttackRange {
  const melee: AttackRange = { kind: "melee", reach: spec.reach ?? 1.5, rangeNormal: null, rangeLong: null };
  const ranged: AttackRange = { kind: "ranged", reach: null, rangeNormal: spec.rangeNormal, rangeLong: spec.rangeLong };
  if (spec.kind === "melee") return melee;
  if (spec.kind === "ranged") return ranged;
  return checkRange(melee, metres) === "normal" ? melee : ranged;
}

/** Tira per colpire e i danni di ogni colpo. Non modifica nulla: il DM applica dopo. */
export async function dmRollMonsterAttack(
  campaignId: string,
  combatId: string,
  input: z.input<typeof RollSchema>,
): Promise<CombatResult<{ name: string; strikes: StrikePreview[] }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    const combat = await combatOf(campaignId, combatId);
    const data = RollSchema.parse(input);
    const combatants = await loadCombatants(getPool(), combatId);
    const { caster, move } = await moveOf(campaignId, combatants, data.attackerId, data.via, data.spell);
    if (move.kind !== "attack") throw new CombatError("Questa azione non è un attacco.");
    if (data.targets.length > Math.max(1, move.strikes)) throw new CombatError(`Al massimo ${move.strikes} colpi.`);

    const map = await loadMap(combat.map_id);
    const scale = map ? effectiveScale(map.map, { distance: map.map.c_grid_distance, units: asUnit(map.map.c_grid_units) }) : null;
    const aTok = map?.tokens.find((t) => t.id === caster.token_id);

    const strikes: StrikePreview[] = [];
    for (const [i, targetId] of data.targets.entries()) {
      const target = combatants.find((c) => c.id === targetId);
      if (!target) throw new CombatError("Bersaglio non trovato.");
      const tTok = map?.tokens.find((t) => t.id === target.token_id);
      const metres = map && scale && aTok && tTok ? tokenDistanceCells(aTok, tTok, map.map.grid_size) * cellMetres(scale) : null;
      let rangeNote: string | null = null;
      let long = false;
      if (metres != null) {
        const r = checkRange(rangeFor(move.spec, metres), metres);
        if (r === "out") rangeNote = `Fuori portata (${formatDistance(metres, "m")})`;
        else if (r === "long") {
          long = true;
          rangeNote = "Gittata lunga: svantaggio";
        }
      }
      const mode = combineMode(data.mode, long);
      const hit = roll(d20Formula(move.spec.toHit, mode), cryptoRng);
      const critical = hit.natural === 20;
      const parts = move.spec.damage.map((p) => {
        const r = roll(critical ? criticalFormula(p.formula) : p.formula, cryptoRng);
        const type = (DAMAGE_TYPES as readonly string[]).includes(p.type) ? (p.type as DamageType) : null;
        return { formula: r.formula, total: Math.max(0, r.total), type: p.type, multiplier: target.defenses ? damageMultiplier(target.defenses, type) : 1 };
      });
      strikes.push({
        targetId,
        mode,
        toHit: { total: hit.total, natural: hit.natural, formula: hit.formula },
        ac: target.ac,
        suggested: suggestHit({ total: hit.total, natural: hit.natural, ac: target.ac }),
        critical,
        parts,
        distance: metres,
        rangeNote,
        condition: move.spec.condition,
      });
      const label = data.targets.length > 1 ? `${move.name} (${i + 1}) → ${target.name}` : `${move.name} → ${target.name}`;
      await saveRoll({ campaignId, userId: user.id, characterId: null, result: hit, reason: `${caster.name}: ${label}`, visibility: data.publicRoll ? "public" : "dm" });
    }
    return { name: move.name, strikes };
  });
}

const ApplySchema = z.object({
  attackerId: z.uuid(),
  ...ViaSchema,
  strikes: z
    .array(
      z.object({
        targetId: z.uuid(),
        hit: z.boolean(),
        critical: z.boolean().default(false),
        mode: z.enum(["normal", "advantage", "disadvantage"]).default("normal"),
        toHitTotal: z.number().int().min(-50).max(100),
        toHitNatural: z.number().int().min(1).max(20).nullable(),
        toHitFormula: z.string().max(40),
        /** Danni finali per parte (già con le difese; il DM può averli cambiati). */
        parts: z.array(z.object({ amount: z.number().int().min(0).max(9999), type: z.string().max(40), formula: z.string().max(60) })).max(6),
        /** Applica la condizione dell'attacco se colpisce. */
        condition: z.enum(CONDITION_KEYS).nullable().default(null),
      }),
    )
    .min(1)
    .max(20),
});

/** Applica i colpi (danni e condizioni) e scala usi e tipo di azione. */
export async function dmApplyMonsterAttack(
  campaignId: string,
  combatId: string,
  input: z.input<typeof ApplySchema>,
): Promise<CombatResult<{ notes: string[] }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const data = ApplySchema.parse(input);

    // 1) usi, righe degli attacchi e registro (in transazione).
    const out = await mutateCombat(combatId, user.id, async (tx) => {
      if (tx.combat.status !== "active") throw new CombatError("Il combattimento non è iniziato.");
      const { caster, move, spend: s } = await moveOf(campaignId, tx.combatants, data.attackerId, data.via, data.spell);
      if (move.kind !== "attack") throw new CombatError("Questa azione non è un attacco.");
      await spend(tx, caster, s);
      if (move.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [caster.id, move.concentration]);
      const castId = data.strikes.length > 1 ? randomUUID() : null;
      const hits: { target: DmCombatant; amount: number; condition: string | null; label: string }[] = [];
      for (const st of data.strikes) {
        const target = tx.combatants.find((c) => c.id === st.targetId);
        if (!target) throw new CombatError("Bersaglio non trovato.");
        const amount = st.hit ? st.parts.reduce((sum, p) => sum + p.amount, 0) : 0;
        const label = st.parts.filter((p) => p.amount > 0).map((p) => `${p.amount}${p.type ? ` ${p.type}` : ""}`).join(" + ");
        await tx.client.query(
          `insert into combat_attacks (combat_id, campaign_id, attacker_id, target_id, user_id, round, attack_name, mode, long_range,
                                       to_hit_total, to_hit_natural, to_hit_formula, target_ac, suggested_hit, critical,
                                       damage_formula, damage_total, damage_type, multiplier, manual, status, damage_applied,
                                       resolved_at, cast_id, cost, condition)
           values ($1, $2, $3, $4, $5, $6, $7, $8, false, $9, $10, $11, $12, $13, $14, $15, $16, $17, 1, false, $18, $19,
                   now(), $20, 'none', $21)`,
          [
            tx.combat.id, campaignId, caster.id, target.id, user.id, tx.combat.round, move.name, st.mode,
            st.toHitTotal, st.toHitNatural, st.toHitFormula, target.ac,
            suggestHit({ total: st.toHitTotal, natural: st.toHitNatural, ac: target.ac }), st.critical,
            st.parts.map((p) => p.formula).join("+") || "0", amount, st.parts[0]?.type ?? "",
            st.hit ? "hit" : "miss", st.hit ? amount : null, castId, st.condition,
          ],
        );
        const crit = st.critical && st.hit ? " con un colpo critico" : "";
        const who = publicName(caster);
        if (!st.hit) {
          tx.log({ kind: "attack", text: `${who} manca ${target.name} (${move.name})${groupVerb(s)}`, public: !target.hidden });
          continue;
        }
        if (target.kind === "pc") {
          tx.log({ kind: "attack", text: `${who} colpisce ${target.name}${crit} (${move.name})${groupVerb(s)}: ${amount} danni${label ? ` (${label})` : ""}`, public: true });
        } else {
          tx.log({ kind: "attack", text: `${who} colpisce ${target.name}${crit} (${move.name})${groupVerb(s)}`, public: !target.hidden });
          tx.log({ kind: "attack", text: `${target.name}: ${amount} danni${label ? ` (${label})` : ""}`, public: false });
        }
        hits.push({ target, amount, condition: st.condition, label: move.name });
      }
      return { hits };
    });

    // 2) PF fuori dalla transazione del combattimento (come la conferma degli attacchi dei giocatori).
    const notes: string[] = [];
    const lines: { text: string; public: boolean }[] = [];
    const all = await loadCombatants(getPool(), combatId);
    for (const h of out.hits) {
      const c = all.find((x) => x.id === h.target.id);
      if (!c || h.amount <= 0) continue;
      if (!(await changeHp(campaignId, user.id, c, "damage", h.amount))) notes.push(`${c.name} non ha punti ferita: danni non applicati.`);
      if (c.concentration) {
        const note = `${c.name}: TS Costituzione CD ${concentrationDc(h.amount)} per mantenere la concentrazione (${c.concentration}).`;
        notes.push(note);
        lines.push({ text: note, public: c.kind === "pc" });
      }
    }

    // 3) condizioni dei colpi andati a segno.
    const withCondition = out.hits.filter((h) => h.condition);
    if (withCondition.length || lines.length) {
      await mutateCombat(combatId, user.id, async (tx) => {
        for (const h of withCondition) {
          const c = tx.combatants.find((x) => x.id === h.target.id);
          if (!c) continue;
          await setCombatantCondition(tx, c, h.condition!, true, null);
          tx.log({ kind: "condition", text: `${c.name}: «${conditionLabel(h.condition!)}» (${h.label})`, public: !c.hidden });
        }
        for (const l of lines) tx.log({ kind: "attack", ...l });
      }, { allowEnded: true });
    }
    return { notes };
  });
}

// ---------------------------------------------------------------------------
// tiri salvezza, colpo sicuro e cure su bersagli scelti
// ---------------------------------------------------------------------------

const EffectSchema = z.object({
  casterId: z.uuid(),
  ...ViaSchema,
  targets: z.array(z.object({ id: z.uuid(), hits: z.number().int().min(1).max(20).default(1) })).min(1).max(20),
});

/**
 * Crea l'effetto in attesa (stesso riquadro di conferma degli incantesimi dei
 * giocatori): i PG tirano il TS dal telefono, mostri e NPC subito.
 */
export async function dmMonsterEffect(
  campaignId: string,
  combatId: string,
  input: z.input<typeof EffectSchema>,
): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const data = EffectSchema.parse(input);
    const out = await mutateCombat(combatId, user.id, async (tx) => {
      if (tx.combat.status !== "active") throw new CombatError("Il combattimento non è iniziato.");
      const { caster, move, spend: s } = await moveOf(campaignId, tx.combatants, data.casterId, data.via, data.spell);
      if (move.kind !== "save" && move.kind !== "auto" && move.kind !== "heal") throw new CombatError("Questa azione non ha bersagli scelti.");
      if (new Set(data.targets.map((t) => t.id)).size !== data.targets.length) throw new CombatError("Bersaglio ripetuto.");
      const picks = data.targets.map((t) => {
        const target = tx.combatants.find((c) => c.id === t.id);
        if (!target || target.defeated) throw new CombatError("Bersaglio non valido.");
        return { target, hits: move.kind === "auto" ? t.hits : 1 };
      });
      if (move.kind === "auto" && picks.reduce((n, p) => n + p.hits, 0) !== move.count) {
        throw new CombatError(`Assegna tutti i ${move.count} dardi.`);
      }
      const record = await spend(tx, caster, s);
      const created = await createTargetedEffect(tx, {
        kind: move.kind,
        caster,
        userId: user.id,
        name: move.name,
        save: move.save,
        dc: move.dc,
        unitFormula: move.unit,
        damageType: move.damageType,
        onSave: move.onSave,
        condition: move.condition,
        picks,
        dice: null,
        cost: "none",
        slot: null,
      });
      await tx.client.query("update combat_areas set spend = $2 where id = $1", [created.id, JSON.stringify(record)]);
      if (move.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [caster.id, move.concentration]);
      return { rolls: created.rolls, name: move.name, heal: move.kind === "heal" };
    });
    for (const r of out.rolls) {
      await saveRoll({ campaignId, userId: user.id, characterId: null, result: r, reason: `${out.name}: ${out.heal ? "cure" : "danni"}`, visibility: "dm" });
    }
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// "Usa" (azioni senza meccanica) e correzioni
// ---------------------------------------------------------------------------

const UseSchema = z.object({ ...ViaSchema });

/** Segna l'uso di un'azione senza meccanica automatica (Scatto, Nascondersi, Volare…), con registro. */
export async function dmUseMonsterAction(campaignId: string, combatantId: string, input: z.input<typeof UseSchema>): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(combatantId);
    const data = UseSchema.parse(input);
    const { rows } = await getPool().query<{ combat_id: string }>("select combat_id from combatants where id = $1 and campaign_id = $2", [
      combatantId,
      campaignId,
    ]);
    if (!rows[0]) throw new CombatError("Partecipante non trovato.");
    await mutateCombat(rows[0].combat_id, user.id, async (tx) => {
      if (tx.combat.status !== "active") throw new CombatError("Il combattimento non è iniziato.");
      const { caster, move, spend: s } = await moveOf(campaignId, tx.combatants, combatantId, data.via, data.spell);
      await spend(tx, caster, s);
      if (move.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [caster.id, move.concentration]);
      const spellish = !!data.spell || data.via.startsWith("spell:");
      tx.log({ kind: "action", text: `${publicName(caster)} ${spellish ? "lancia" : "usa"} ${move.name}${groupVerb(s)}`, public: true });
    });
    return undefined;
  });
}

const UsesPatchSchema = z.union([
  z.object({ key: z.string().min(1).max(160), used: z.number().int().min(0).max(20) }),
  z.object({ legendaryUsed: z.number().int().min(0).max(10) }),
]);

/** Correzione a mano: usi di un'azione (0 = di nuovo disponibile) o azioni leggendarie usate. */
export async function dmSetMonsterUses(campaignId: string, combatantId: string, input: z.input<typeof UsesPatchSchema>): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(combatantId);
    const data = UsesPatchSchema.parse(input);
    const { rows } = await getPool().query<{ combat_id: string }>("select combat_id from combatants where id = $1 and campaign_id = $2", [
      combatantId,
      campaignId,
    ]);
    if (!rows[0]) throw new CombatError("Partecipante non trovato.");
    await mutateCombat(rows[0].combat_id, user.id, async (tx) => {
      const c = tx.combatants.find((x) => x.id === combatantId);
      if (!c) throw new CombatError("Partecipante non trovato.");
      if ("legendaryUsed" in data) {
        await tx.client.query("update combatants set legendary_used = $2 where id = $1", [c.id, data.legendaryUsed]);
        return;
      }
      const uses = { ...c.action_uses };
      if (data.used > 0) uses[data.key] = data.used;
      else delete uses[data.key];
      await tx.client.query("update combatants set action_uses = $2 where id = $1", [c.id, JSON.stringify(uses)]);
      if (data.used === 0) tx.log({ kind: "recharge", text: `${c.name}: ${data.key.replace(/^[a-z]+:/, "")} di nuovo disponibile`, public: false });
    });
    return undefined;
  });
}
