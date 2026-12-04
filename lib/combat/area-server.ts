// Creazione di un'area d'effetto dentro una transazione di combattimento
// (usata dalle azioni del giocatore e del DM). Il server ricalcola sempre
// forma, gittata, visibilità e bersagli: dal client arriva solo il punto toccato.

import type { Point } from "@/lib/maps/geometry";
import { computeVision, isVisible } from "@/lib/maps/geometry";
import { asUnit, effectiveScale, formatDistance } from "@/lib/maps/scale";
import { loadMap } from "@/lib/live/state";
import { d20Formula, manualRoll, roll, type RollResult } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import { ABILITY_LABEL, DAMAGE_TYPES, type Ability } from "@/lib/rules/dnd5e/core";
import { CombatError, characterAttackOptions, type CombatTx } from "./server";
import { affectedTokens, areaCells, distanceToPointCells, fromCaster, placeArea, type AreaShape } from "./area";
import { cellMetres, checkRange, tokenDistanceCells, type AttackRange } from "./attack";
import { hitsFormula } from "./spell";
import { damageMultiplier, type DamageType } from "./rules";
import type { DmCombatant } from "./types";

export interface NewArea {
  caster: DmCombatant | null;
  name: string;
  shape: AreaShape;
  size: number;
  width: number;
  range: number;
  save: Ability;
  dc: number;
  damageFormula: string;
  damageType: string;
  onSave: "half" | "none";
  aim: Point;
  /** Pedine nell'area che chi la crea sceglie di non colpire (es. alleati). */
  exclude?: string[];
  /** Dadi fisici: somma dei dadi di danno (null = tira il server). */
  damageDice: number | null;
  /** Controlla gittata e visibilità dalla pedina di chi lancia (giocatori). */
  checkReach: boolean;
  cost: "action" | "bonus" | "attack" | "none";
  slot: { kind: "slot" | "pact"; level: number } | null;
  userId: string | null;
  /** Condizione per chi fallisce il TS. */
  condition?: string | null;
}

const EPS = 1e-6;

export async function createArea(tx: CombatTx, input: NewArea): Promise<{ id: string; damage: RollResult; targets: number }> {
  const map = await loadMap(tx.combat.map_id);
  if (!map) throw new CombatError("Mappa non trovata.");
  const grid = map.map;
  const scale = effectiveScale(grid, { distance: grid.c_grid_distance, units: asUnit(grid.c_grid_units) });
  const mpc = cellMetres(scale);
  const casterTok = input.caster?.token_id ? map.tokens.find((t) => t.id === input.caster!.token_id) : undefined;
  if (input.caster && !casterTok && (fromCaster(input) || input.checkReach)) {
    throw new CombatError("Serve la pedina di chi crea l'area sulla mappa.");
  }

  const geometry = placeArea(input, casterTok ?? null, input.aim, grid, mpc);

  if (input.checkReach && casterTok && !fromCaster(input)) {
    const metres = distanceToPointCells(casterTok, geometry.origin, grid.grid_size) * mpc;
    if (metres > input.range + EPS) throw new CombatError(`Troppo lontano: il punto è a ${formatDistance(metres, "m")}.`);
    if (casterTok.vision_enabled && !isVisible(geometry.origin, computeVision(grid, map.walls, [casterTok]))) {
      throw new CombatError("Non vedi quel punto.");
    }
  }

  // Bersagli: partecipanti non sconfitti con la pedina nell'area (chi crea un'emanazione ne è escluso).
  const cells = areaCells(geometry, grid, map.walls);
  const byToken = new Map(tx.combatants.filter((c) => c.token_id && !c.defeated).map((c) => [c.token_id!, c]));
  const candidates = map.tokens.filter((t) => byToken.has(t.id));
  const inside = affectedTokens(cells, candidates, grid)
    .map((t) => byToken.get(t.id)!)
    .filter((c) => !(geometry.shape === "emanation" && c.id === input.caster?.id));
  // Bersagli scelti: chi crea l'area può risparmiare alcune creature al suo interno.
  const excluded = new Set(input.exclude ?? []);
  const hit = inside.filter((c) => !excluded.has(c.token_id!));
  const spared = inside.filter((c) => excluded.has(c.token_id!));

  const damage = rollDamage(input.damageFormula, input.damageDice);
  const areaId = await insertEffect(tx, {
    kind: "area",
    caster: input.caster,
    userId: input.userId,
    name: input.name,
    geometry,
    save: input.save,
    dc: input.dc,
    damageFormula: damage.formula,
    damageTotal: damage.total,
    damageType: input.damageType,
    onSave: input.onSave,
    manual: input.damageDice != null,
    slot: input.slot,
    cost: input.cost,
    condition: input.condition ?? null,
  });
  await insertSaveTargets(tx, areaId, hit, input.save, input.dc, input.damageType);

  const who = input.caster && !input.caster.hidden ? `${input.caster.name} usa ` : "";
  tx.log({ kind: "area", text: `${who}${input.name}${who ? "" : " (area)"}`, public: true });
  tx.log({
    kind: "area",
    text: `${input.name}: TS ${ABILITY_LABEL[input.save].short} CD ${input.dc}, ${damage.total} danni${input.damageType ? ` da ${input.damageType}` : ""}; bersagli: ${hit.map((c) => c.name).join(", ") || "nessuno"}${spared.length ? `; risparmiati: ${spared.map((c) => c.name).join(", ")}` : ""}`,
    public: false,
  });
  return { id: areaId, damage, targets: hit.length };
}

// ---------------------------------------------------------------------------
// parti comuni ad aree ed effetti su bersagli scelti (Fase F)
// ---------------------------------------------------------------------------

/** Tira i danni (o registra la somma dei dadi fisici); formula vuota = nessun danno. */
export function rollDamage(formula: string, dice: number | null): RollResult {
  const f = formula.trim() || "0";
  return dice == null ? roll(f, cryptoRng) : manualRoll(f, dice);
}

const damageTypeOf = (t: string) => ((DAMAGE_TYPES as readonly string[]).includes(t) ? (t as DamageType) : null);

interface EffectRow {
  kind: "area" | "save" | "auto" | "heal";
  caster: DmCombatant | null;
  userId: string | null;
  name: string;
  geometry: unknown;
  save: Ability | null;
  dc: number | null;
  damageFormula: string;
  damageTotal: number;
  damageType: string;
  onSave: "half" | "none";
  manual: boolean;
  slot: { kind: "slot" | "pact"; level: number } | null;
  cost: "action" | "bonus" | "attack" | "none";
  condition: string | null;
}

async function insertEffect(tx: CombatTx, e: EffectRow) {
  const { rows } = await tx.client.query<{ id: string }>(
    `insert into combat_areas (combat_id, campaign_id, caster_id, user_id, round, name, kind, geometry, save_ability, dc,
                               damage_formula, damage_total, damage_type, on_save, manual, slot_kind, slot_level, cost, condition)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) returning id`,
    [
      tx.combat.id, tx.combat.campaign_id, e.caster?.id ?? null, e.userId, tx.combat.round, e.name, e.kind,
      e.geometry == null ? null : JSON.stringify(e.geometry), e.save, e.dc, e.damageFormula, Math.max(0, e.damageTotal),
      e.damageType, e.onSave, e.manual, e.slot?.kind ?? null, e.slot?.level ?? null, e.cost, e.condition,
    ],
  );
  return rows[0].id;
}

/** TS dei PG dalla scheda (li tirano dal telefono); quelli di mostri e NPC si tirano subito. */
async function insertSaveTargets(tx: CombatTx, areaId: string, hit: DmCombatant[], save: Ability, dc: number, damageType: string) {
  const type = damageTypeOf(damageType);
  const pcSaves = await characterAttackOptions(
    tx.client,
    hit.filter((c) => c.character_id).map((c) => c.character_id!),
  );
  for (const c of hit) {
    const pc = !!c.character_id;
    const bonus = pc ? (pcSaves.get(c.character_id!)?.saves[save] ?? 0) : (c.saves?.[save] ?? 0);
    const mult = !pc && c.defenses ? damageMultiplier(c.defenses, type) : 1;
    let total: number | null = null;
    let natural: number | null = null;
    if (!pc) {
      const r = roll(d20Formula(bonus), cryptoRng);
      total = r.total;
      natural = r.natural;
    }
    await tx.client.query(
      `insert into combat_area_targets (area_id, combatant_id, save_bonus, save_total, save_natural, save_source, success, multiplier)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [areaId, c.id, bonus, total, natural, pc ? null : "dm", total == null ? null : total >= dc, mult],
    );
  }
}

export interface NewTargetedEffect {
  kind: "save" | "auto" | "heal";
  caster: DmCombatant;
  userId: string;
  name: string;
  save: Ability;
  dc: number;
  /** Danni o cure per bersaglio (TS, cura) o per dardo (colpo sicuro); "" = nessuno. */
  unitFormula: string;
  damageType: string;
  onSave: "half" | "none";
  condition: string | null;
  picks: { target: DmCombatant; hits: number }[];
  /** Dadi fisici: TS = [somma unica]; colpo sicuro e cura = una somma per bersaglio. */
  dice: number[] | null;
  cost: "action" | "bonus" | "none";
  slot: { kind: "slot" | "pact"; level: number } | null;
}

/**
 * Effetto su bersagli scelti (TS, colpo sicuro, cura), in attesa del DM come
 * un'area senza sagoma. Restituisce i tiri dei danni (solo per il DM).
 */
export async function createTargetedEffect(tx: CombatTx, input: NewTargetedEffect): Promise<{ id: string; rolls: RollResult[] }> {
  const rolls: RollResult[] = [];
  const shared = input.kind === "save" ? rollDamage(input.unitFormula, input.dice?.[0] ?? null) : null;
  if (shared && input.unitFormula) rolls.push(shared);
  const id = await insertEffect(tx, {
    kind: input.kind,
    caster: input.caster,
    userId: input.userId,
    name: input.name,
    geometry: null,
    save: input.kind === "save" ? input.save : null,
    dc: input.kind === "save" ? input.dc : null,
    damageFormula: shared ? shared.formula : input.unitFormula || "0",
    damageTotal: shared ? shared.total : 0,
    damageType: input.damageType,
    onSave: input.onSave,
    manual: input.dice != null,
    slot: input.slot,
    cost: input.cost,
    condition: input.condition,
  });

  if (input.kind === "save") {
    await insertSaveTargets(tx, id, input.picks.map((p) => p.target), input.save, input.dc, input.damageType);
  } else {
    const type = damageTypeOf(input.damageType);
    for (const [i, p] of input.picks.entries()) {
      const r = rollDamage(hitsFormula(input.unitFormula || "0", p.hits), input.dice?.[i] ?? null);
      rolls.push(r);
      const c = p.target;
      const mult = input.kind === "auto" && !c.character_id && c.defenses ? damageMultiplier(c.defenses, type) : 1;
      await tx.client.query(
        `insert into combat_area_targets (area_id, combatant_id, multiplier, hits, damage_total, damage_formula)
         values ($1, $2, $3, $4, $5, $6)`,
        [id, c.id, mult, p.hits, Math.max(0, r.total), r.formula],
      );
    }
  }

  const names = input.picks.map((p) => (p.hits > 1 ? `${p.target.name} (×${p.hits})` : p.target.name)).join(", ");
  tx.log({ kind: "spell", text: `${input.caster.name} lancia ${input.name} su ${names}`, public: true });
  return { id, rolls };
}

/**
 * Bersagli di un incantesimo lanciato da un giocatore: esistono, sono visibili
 * alla sua pedina e in gittata. Restituisce bersaglio e distanza (m).
 */
export async function checkSpellTargets(
  tx: CombatTx,
  caster: DmCombatant,
  targetIds: string[],
  rule: { range: AttackRange; allowSelf: boolean },
): Promise<Map<string, { target: DmCombatant; metres: number; long: boolean }>> {
  if (!caster.token_id) throw new CombatError("La tua pedina non è sulla mappa.");
  const map = await loadMap(tx.combat.map_id);
  const casterTok = map?.tokens.find((t) => t.id === caster.token_id);
  if (!map || !casterTok) throw new CombatError("Pedine non trovate sulla mappa.");
  const scale = effectiveScale(map.map, { distance: map.map.c_grid_distance, units: asUnit(map.map.c_grid_units) });
  const mpc = cellMetres(scale);
  const vision = casterTok.vision_enabled ? computeVision(map.map, map.walls, [casterTok]) : null;
  const out = new Map<string, { target: DmCombatant; metres: number; long: boolean }>();
  for (const id of targetIds) {
    const target = tx.combatants.find((c) => c.id === id);
    if (!target || target.hidden || target.defeated) throw new CombatError("Bersaglio non valido.");
    if (target.id === caster.id) {
      if (!rule.allowSelf) throw new CombatError("Non puoi bersagliare te stesso.");
      out.set(id, { target, metres: 0, long: false });
      continue;
    }
    const tok = target.token_id ? map.tokens.find((t) => t.id === target.token_id) : undefined;
    if (!tok || tok.hidden) throw new CombatError(`${target.name}: pedina non sulla mappa.`);
    const metres = tokenDistanceCells(casterTok, tok, map.map.grid_size) * mpc;
    const range = checkRange(rule.range, metres);
    if (range === "out") throw new CombatError(`${target.name} è fuori gittata (${formatDistance(metres, "m")}).`);
    if (vision && !isVisible(tok, vision)) throw new CombatError(`Non vedi ${target.name}.`);
    out.set(id, { target, metres, long: range === "long" });
  }
  return out;
}
