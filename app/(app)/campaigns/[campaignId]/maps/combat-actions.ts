"use server";

// Azioni del DM sul combattimento a turni (tracker nell'editor della mappa).

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getPool } from "@/lib/db/pool";
import type { MapToken } from "@/lib/db/types";
import { publish } from "@/lib/live/bus";
import { d20Formula, roll } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import {
  CONDITION_KEYS,
  DAMAGE_TYPES,
  computeStatblock,
  conditionLabel,
  exhaustionD20Penalty,
  readStatblock,
} from "@/lib/rules/dnd5e";
import { saveRoll } from "@/lib/sheets/server";
import { npcStatblock } from "@/lib/monsters/server";
import {
  CombatError,
  advanceTurn,
  beginCombat,
  combatById,
  loadCombatants,
  mutateCombat,
  openCombat,
  setCombatantCondition,
  statblockSpeedCells,
  type CombatTx,
} from "@/lib/combat/server";
import { applyMultiplier, concentrationDc, swapTiebreak, type DamageMultiplier } from "@/lib/combat/rules";
import type { CombatAttack, CombatResult, DmCombatant } from "@/lib/combat/types";
import { createArea } from "@/lib/combat/area-server";
import { changeHp, dm, guard, refundSlot, uuid } from "@/lib/combat/dm-server";
import { refundSpend, spendMonsterArea, type SpendRecord } from "@/lib/combat/monster-server";
import { AREA_SHAPES } from "@/lib/combat/area";
import { ABILITIES, ABILITY_LABEL } from "@/lib/rules/dnd5e/core";

/** Il combattimento esiste e appartiene alla campagna. */
async function combatOf(campaignId: string, combatId: string) {
  uuid.parse(combatId);
  const c = await combatById(getPool(), combatId);
  if (!c || c.campaign_id !== campaignId) throw new CombatError("Combattimento non trovato.");
  return c;
}

async function combatantOf(campaignId: string, combatantId: string) {
  uuid.parse(combatantId);
  const { rows } = await getPool().query<{ combat_id: string }>(
    "select combat_id from combatants where id = $1 and campaign_id = $2",
    [combatantId, campaignId],
  );
  if (!rows[0]) throw new CombatError("Partecipante non trovato.");
  return rows[0].combat_id;
}

function find(tx: CombatTx, id: string) {
  const c = tx.combatants.find((x) => x.id === id);
  if (!c) throw new CombatError("Partecipante non trovato.");
  return c;
}

// ---------------------------------------------------------------------------
// preparazione
// ---------------------------------------------------------------------------

const ParticipantsSchema = z.object({
  tokenIds: z.array(z.uuid()).min(1).max(200),
  /** Mostri dello stesso tipo in un solo turno. */
  group: z.boolean(),
});

/** Inserisce i token come partecipanti (saltando quelli già presenti). */
async function insertParticipants(tx: CombatTx, campaignId: string, tokenIds: string[], group: boolean) {
  const { rows: tokens } = await tx.client.query<MapToken>(
    "select * from map_tokens where id = any($1) and map_id = $2 and campaign_id = $3 order by name",
    [tokenIds, tx.combat.map_id, campaignId],
  );
  const present = new Set(tx.combatants.map((c) => c.token_id));
  let added = 0;
  for (const t of tokens) {
    if (present.has(t.id)) continue;
    const id = randomUUID();
    let bonus = 0;
    let speed = 6;
    let turnKey: string = id;
    let initiative: number | null = null;

    if (t.character_id) {
      const { rows } = await tx.client.query<{ initiative_bonus: number; exhaustion: number; speed: number }>(
        "select initiative_bonus, exhaustion, speed from characters where id = $1",
        [t.character_id],
      );
      if (rows[0]) {
        bonus = rows[0].initiative_bonus - exhaustionD20Penalty(rows[0].exhaustion);
        speed = rows[0].speed;
      }
    } else {
      let raw: unknown = null;
      if (t.monster_id) {
        const { rows } = await tx.client.query<{ statblock: unknown }>("select statblock from monsters where id = $1", [
          t.monster_id,
        ]);
        raw = rows[0]?.statblock ?? null;
      } else if (t.npc_id) {
        raw = (await npcStatblock(campaignId, t.npc_id))?.statblock ?? null;
      }
      if (raw) {
        bonus = computeStatblock(readStatblock(raw)).initiative;
        speed = statblockSpeedCells(raw);
      }
      if (group && t.monster_id) {
        turnKey = `m:${t.monster_id}`;
        // Si unisce a un gruppo esistente: stessa iniziativa.
        const mate = tx.combatants.find((c) => c.turn_key === turnKey);
        initiative = mate?.initiative ?? null;
      }
    }

    await tx.client.query(
      `insert into combatants
         (id, combat_id, campaign_id, token_id, character_id, npc_id, monster_id, name, turn_key,
          initiative, initiative_bonus, speed, hidden)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        tx.combat.id,
        campaignId,
        t.id,
        t.character_id,
        t.character_id ? null : t.npc_id,
        t.character_id ? null : t.monster_id,
        t.name,
        turnKey,
        initiative,
        bonus,
        speed,
        t.hidden,
      ],
    );
    tx.combatants.push({ id, turn_key: turnKey, initiative, token_id: t.id } as DmCombatant);
    added++;
  }
  return added;
}

/** Nuovo combattimento sulla mappa, in preparazione (iniziativa da tirare). */
export async function createCombat(
  campaignId: string,
  mapId: string,
  input: z.input<typeof ParticipantsSchema> & { encounterId?: string | null },
): Promise<CombatResult<{ id: string }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(mapId);
    const data = ParticipantsSchema.parse(input);
    const encounterId = input.encounterId ? uuid.parse(input.encounterId) : null;
    const pool = getPool();
    const { rowCount } = await pool.query("select 1 from maps where id = $1 and campaign_id = $2", [mapId, campaignId]);
    if (!rowCount) throw new CombatError("Mappa non trovata.");
    if (await openCombat(pool, mapId)) throw new CombatError("C'è già un combattimento su questa mappa.");
    if (encounterId) {
      const { rowCount: ok } = await pool.query("select 1 from encounters where id = $1 and campaign_id = $2", [
        encounterId,
        campaignId,
      ]);
      if (!ok) throw new CombatError("Incontro non trovato.");
    }

    let id: string;
    try {
      const { rows } = await pool.query<{ id: string }>(
        "insert into combats (campaign_id, map_id, encounter_id) values ($1, $2, $3) returning id",
        [campaignId, mapId, encounterId],
      );
      id = rows[0].id;
    } catch (err) {
      if ((err as { code?: string }).code === "23505") throw new CombatError("C'è già un combattimento su questa mappa.");
      throw err;
    }
    await mutateCombat(id, user.id, async (tx) => {
      const n = await insertParticipants(tx, campaignId, data.tokenIds, data.group);
      tx.log({ kind: "setup", text: `Preparazione del combattimento: ${n} partecipanti. Tirate l'iniziativa!`, public: true });
    });
    return { id };
  });
}

export async function addCombatants(
  campaignId: string,
  combatId: string,
  input: z.input<typeof ParticipantsSchema>,
): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const data = ParticipantsSchema.parse(input);
    await mutateCombat(combatId, user.id, async (tx) => {
      const n = await insertParticipants(tx, campaignId, data.tokenIds, data.group);
      if (n) tx.log({ kind: "join", text: `Entrano in combattimento ${n} partecipanti.` });
    });
    return undefined;
  });
}

export async function removeCombatant(campaignId: string, combatantId: string): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    const combatId = await combatantOf(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const c = find(tx, combatantId);
      const alone = tx.combatants.filter((x) => x.turn_key === c.turn_key).length === 1;
      // Se esce l'unico partecipante del turno attuale, il turno passa al successivo.
      if (alone && tx.combat.status === "active" && tx.combat.current_turn === c.turn_key) {
        await advanceTurn(tx, 1);
      }
      await tx.client.query("delete from combatants where id = $1", [c.id]);
      tx.log({ kind: "leave", text: `${c.name} esce dal combattimento.`, public: !c.hidden });
    });
    return undefined;
  });
}

/** Annulla un combattimento ancora in preparazione. */
export async function cancelCombat(campaignId: string, combatId: string): Promise<CombatResult> {
  return guard(async () => {
    await dm(campaignId);
    const c = await combatOf(campaignId, combatId);
    if (c.status !== "setup") throw new CombatError("Il combattimento è già iniziato: usa «Termina».");
    await getPool().query("delete from combats where id = $1", [combatId]);
    await publish({ campaignId, mapId: c.map_id, kind: "combat" });
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// iniziativa
// ---------------------------------------------------------------------------

/** Bonus d'iniziativa aggiornato (per i PG dalla scheda, con l'indebolimento). */
async function freshBonus(tx: CombatTx, c: DmCombatant) {
  if (!c.character_id) return c.initiative_bonus;
  const { rows } = await tx.client.query<{ initiative_bonus: number; exhaustion: number }>(
    "select initiative_bonus, exhaustion from characters where id = $1",
    [c.character_id],
  );
  return rows[0] ? rows[0].initiative_bonus - exhaustionD20Penalty(rows[0].exhaustion) : c.initiative_bonus;
}

/**
 * Il DM tira l'iniziativa: un tiro per turno (i gruppi tirano una volta).
 *   scope "monsters" → mostri e NPC che non l'hanno ancora
 *   scope "missing"  → tutti quelli che non l'hanno ancora (anche i PG)
 *   ids              → i turni dei partecipanti indicati (ritira)
 */
export async function dmRollInitiative(
  campaignId: string,
  combatId: string,
  target: { scope: "monsters" | "missing" } | { ids: string[] },
): Promise<CombatResult<number>> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const rolls: { name: string; characterId: string | null; formula: string; total: number; result: ReturnType<typeof roll>; hidden: boolean }[] = [];
    await mutateCombat(combatId, user.id, async (tx) => {
      const ids = "ids" in target ? new Set(z.array(z.uuid()).max(200).parse(target.ids)) : null;
      const scope = "scope" in target ? z.enum(["monsters", "missing"]).parse(target.scope) : null;
      for (const turn of tx.turns) {
        const pick =
          ids != null
            ? turn.members.some((m) => ids.has(m.id))
            : turn.initiative == null && (scope === "missing" || turn.members.every((m) => m.kind !== "pc"));
        if (!pick) continue;
        const lead = turn.members[0];
        const bonus = await freshBonus(tx, lead);
        const result = roll(d20Formula(bonus), cryptoRng);
        await tx.client.query("update combatants set initiative = $3 where combat_id = $1 and turn_key = $2", [
          tx.combat.id,
          turn.key,
          result.total,
        ]);
        const name = turn.members.length > 1 ? `${lead.name.replace(/\s+\d+$/, "")} (×${turn.members.length})` : lead.name;
        const hidden = turn.members.every((m) => m.hidden);
        tx.log({ kind: "initiative", text: `Iniziativa ${name}: ${result.total}`, public: !hidden });
        rolls.push({ name, characterId: lead.character_id, formula: result.formula, total: result.total, result, hidden });
      }
    });
    for (const r of rolls) {
      await saveRoll({
        campaignId,
        userId: user.id,
        characterId: r.characterId,
        result: r.result,
        reason: `Iniziativa${r.characterId ? "" : ` · ${r.name}`}`,
        visibility: r.characterId && !r.hidden ? "public" : "dm",
      });
    }
    return rolls.length;
  });
}

/** Imposta (o cancella) l'iniziativa di un turno: dado fisico o correzione. */
export async function setInitiative(campaignId: string, combatantId: string, value: number | null): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    const v = z.number().int().min(-20).max(99).nullable().parse(value);
    const combatId = await combatantOf(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const c = find(tx, combatantId);
      await tx.client.query(
        "update combatants set initiative = $3, tiebreak = 0 where combat_id = $1 and turn_key = $2",
        [tx.combat.id, c.turn_key, v],
      );
      if (v != null) tx.log({ kind: "initiative", text: `Iniziativa ${c.name}: ${v}`, public: !c.hidden });
    });
    return undefined;
  });
}

/** Separa un gruppo: ogni membro ha il proprio turno (stessa iniziativa, ordine modificabile). */
export async function splitGroup(campaignId: string, combatantId: string): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    const combatId = await combatantOf(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const c = find(tx, combatantId);
      const members = tx.combatants.filter((x) => x.turn_key === c.turn_key);
      if (members.length < 2) return;
      const wasCurrent = tx.combat.current_turn === c.turn_key;
      for (const [i, m] of members.entries()) {
        await tx.client.query("update combatants set turn_key = $2, tiebreak = $3 where id = $1", [m.id, m.id, i + 1]);
      }
      if (wasCurrent) {
        await tx.client.query("update combats set current_turn = $2 where id = $1", [tx.combat.id, members[0].id]);
      }
      tx.log({ kind: "split", text: `${c.name.replace(/\s+\d+$/, "")}: turni separati.` });
    });
    return undefined;
  });
}

/** Sposta un turno di un posto, tra quelli con la stessa iniziativa. */
export async function moveTurn(campaignId: string, combatId: string, turnKey: string, dir: -1 | 1): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    z.string().min(1).max(80).parse(turnKey);
    z.union([z.literal(-1), z.literal(1)]).parse(dir);
    await mutateCombat(combatId, user.id, async (tx) => {
      const next = swapTiebreak(tx.turns, turnKey, dir);
      if (!next) throw new CombatError("Si possono scambiare solo turni con la stessa iniziativa.");
      for (const [key, tiebreak] of next) {
        await tx.client.query("update combatants set tiebreak = $3 where combat_id = $1 and turn_key = $2", [
          tx.combat.id,
          key,
          tiebreak,
        ]);
      }
    });
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// turni
// ---------------------------------------------------------------------------

export async function startCombat(campaignId: string, combatId: string): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    await mutateCombat(combatId, user.id, (tx) => beginCombat(tx));
    return undefined;
  });
}

/** Turno successivo (1) o precedente (−1). `version` evita i doppi clic e le corse con i telefoni. */
export async function changeTurn(campaignId: string, combatId: string, dir: 1 | -1, version: number): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    z.union([z.literal(-1), z.literal(1)]).parse(dir);
    await mutateCombat(combatId, user.id, (tx) => advanceTurn(tx, dir), { expectVersion: z.number().int().parse(version) });
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// danni, cure, condizioni
// ---------------------------------------------------------------------------

const HpSchema = z.object({
  kind: z.enum(["damage", "heal"]),
  amount: z.number().int().min(0).max(9999),
  damageType: z.enum(DAMAGE_TYPES).nullable().optional(),
  targets: z
    .array(z.object({ id: z.uuid(), multiplier: z.union([z.literal(0), z.literal(0.5), z.literal(1), z.literal(2)]) }))
    .min(1)
    .max(100),
});

const MULT_LABEL: Record<DamageMultiplier, string> = { 0: " (immune)", 0.5: " (resiste)", 1: "", 2: " (vulnerabile)" };

/** Danni o cure a più bersagli, con resistenze/vulnerabilità/immunità per bersaglio. */
export async function applyCombatHp(
  campaignId: string,
  combatId: string,
  input: z.input<typeof HpSchema>,
): Promise<CombatResult<{ notes: string[] }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const data = HpSchema.parse(input);
    const all = await loadCombatants(getPool(), combatId);
    const lines: { text: string; public: boolean }[] = [];
    const notes: string[] = [];

    for (const t of data.targets) {
      const c = all.find((x) => x.id === t.id);
      if (!c) continue;
      const amount = data.kind === "damage" ? applyMultiplier(data.amount, t.multiplier) : data.amount;
      const tag = data.kind === "damage" ? MULT_LABEL[t.multiplier] : "";
      if (!(await changeHp(campaignId, user.id, c, data.kind, amount))) {
        notes.push(`${c.name} non ha punti ferita.`);
        continue;
      }
      let line = `${c.name}: ${data.kind === "damage" ? `${amount} danni` : `cura ${amount} PF`}${tag}`;
      if (data.damageType && data.kind === "damage") line += ` da ${data.damageType}`;
      // I numeri dei mostri restano al DM; quelli del gruppo sono pubblici.
      lines.push({ text: line, public: c.kind === "pc" });
      if (data.kind === "damage" && amount > 0 && c.concentration) {
        const note = `${c.name}: TS Costituzione CD ${concentrationDc(amount)} per mantenere la concentrazione (${c.concentration}).`;
        notes.push(note);
        lines.push({ text: note, public: c.kind === "pc" });
      }
    }

    await mutateCombat(combatId, user.id, (tx) => {
      for (const l of lines) tx.log({ kind: data.kind, text: l.text, public: l.public });
    });
    return { notes };
  });
}

export async function setCondition(
  campaignId: string,
  combatantId: string,
  input: { key: string; on: boolean; rounds?: number | null },
): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    const data = z
      .object({ key: z.enum(CONDITION_KEYS), on: z.boolean(), rounds: z.number().int().min(1).max(100).nullable().optional() })
      .parse(input);
    const combatId = await combatantOf(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const c = find(tx, combatantId);
      await setCombatantCondition(tx, c, data.key, data.on, data.rounds ?? null);
      const label = conditionLabel(data.key);
      tx.log({
        kind: "condition",
        text: data.on
          ? `${c.name}: «${label}»${data.rounds ? ` per ${data.rounds} ${data.rounds === 1 ? "round" : "round"}` : ""}`
          : `${c.name}: non più «${label}»`,
        public: !c.hidden,
      });
    });
    return undefined;
  });
}

const CombatantPatchSchema = z
  .object({
    hidden: z.boolean(),
    defeated: z.boolean(),
    movement_used: z.number().min(0).max(1000),
    dashed: z.boolean(),
    action_used: z.boolean(),
    bonus_used: z.boolean(),
    reaction_used: z.boolean(),
    concentration: z.string().trim().max(120).nullable(),
  })
  .partial();

export async function updateCombatant(
  campaignId: string,
  combatantId: string,
  patch: z.input<typeof CombatantPatchSchema>,
): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    const p = CombatantPatchSchema.parse(patch);
    const combatId = await combatantOf(campaignId, combatantId);
    await mutateCombat(combatId, user.id, async (tx) => {
      const c = find(tx, combatantId);
      const sets: string[] = [];
      const values: unknown[] = [c.id];
      for (const [k, v] of Object.entries(p)) {
        values.push(k === "concentration" && v === "" ? null : v);
        sets.push(`${k} = $${values.length}`);
      }
      if (sets.length === 0) return;
      await tx.client.query(`update combatants set ${sets.join(", ")} where id = $1`, values);
      // Rivelare o nascondere un partecipante vale anche per il suo token.
      if (p.hidden !== undefined && c.token_id) {
        await tx.client.query("update map_tokens set hidden = $2 where id = $1", [c.token_id, p.hidden]);
        tx.touchMap();
      }
      if (p.hidden === false && c.hidden) tx.log({ kind: "reveal", text: `Compare ${c.name}!`, public: true });
      if (p.defeated !== undefined && p.defeated !== c.defeated) {
        tx.log({ kind: "defeated", text: p.defeated ? `${c.name} è sconfitto.` : `${c.name} torna in combattimento.`, public: !c.hidden });
      }
      if (p.concentration !== undefined && (p.concentration || null) !== c.concentration) {
        tx.log({
          kind: "concentration",
          text: p.concentration ? `${c.name} si concentra su ${p.concentration}.` : `${c.name} perde la concentrazione.`,
          public: !c.hidden && c.kind === "pc",
        });
      }
    });
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// fine
// ---------------------------------------------------------------------------

export interface CombatSummary {
  rounds: number;
  defeated: string[];
  xpDefeated: number;
  xpAll: number;
  encounterXp: number | null;
  partySize: number;
}

export async function endCombat(
  campaignId: string,
  combatId: string,
  opts: { completeEncounter: boolean },
): Promise<CombatResult<CombatSummary>> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const complete = z.boolean().parse(opts.completeEncounter);
    return mutateCombat(combatId, user.id, async (tx) => {
      const foes = tx.combatants.filter((c) => c.kind !== "pc");
      const defeated = foes.filter((c) => c.defeated);
      let encounterXp: number | null = null;
      if (tx.combat.encounter_id) {
        const { rows } = await tx.client.query<{ xp: number | null }>("select xp from encounters where id = $1", [
          tx.combat.encounter_id,
        ]);
        encounterXp = rows[0]?.xp ?? null;
        if (complete) await tx.client.query("update encounters set completed = true where id = $1", [tx.combat.encounter_id]);
      }
      await tx.client.query("update combats set status = 'ended', ended_at = now(), current_turn = null where id = $1", [
        tx.combat.id,
      ]);
      const summary: CombatSummary = {
        rounds: tx.combat.round,
        defeated: defeated.map((c) => c.name),
        xpDefeated: defeated.reduce((s, c) => s + c.xp, 0),
        xpAll: foes.reduce((s, c) => s + c.xp, 0),
        encounterXp,
        partySize: tx.combatants.filter((c) => c.kind === "pc").length,
      };
      tx.log({ kind: "end", text: `Fine del combattimento dopo ${summary.rounds} round.`, public: true });
      return summary;
    });
  });
}

// ---------------------------------------------------------------------------
// attacchi dei giocatori (Fase D): il DM conferma
// ---------------------------------------------------------------------------

const ResolveSchema = z.object({
  outcome: z.enum(["hit", "miss", "cancel"]),
  /** Danni da applicare se colpisce (già con resistenze; il DM può cambiarli). */
  damage: z.number().int().min(0).max(9999).optional(),
});

/**
 * Colpito (applica i danni), Mancato, oppure Annulla (l'attacco non conta e
 * viene restituito al giocatore se è ancora il suo turno).
 */
export async function resolveAttack(
  campaignId: string,
  attackId: string,
  input: z.input<typeof ResolveSchema>,
): Promise<CombatResult<{ notes: string[] }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(attackId);
    const data = ResolveSchema.parse(input);
    if (data.outcome === "hit" && data.damage == null) throw new CombatError("Indica i danni.");

    // Cambio di stato atomico: un doppio clic non applica i danni due volte.
    const status = data.outcome === "cancel" ? "cancelled" : data.outcome;
    const { rows } = await getPool().query<CombatAttack & { combat_id: string }>(
      `update combat_attacks set status = $3, resolved_at = now(), damage_applied = $4
        where id = $1 and campaign_id = $2 and status = 'pending'
        returning *`,
      [attackId, campaignId, status, data.outcome === "hit" ? data.damage : null],
    );
    const a = rows[0];
    if (!a) throw new CombatError("Attacco già risolto o non trovato.");

    const all = await loadCombatants(getPool(), a.combat_id);
    const attacker = all.find((c) => c.id === a.attacker_id);
    const target = all.find((c) => c.id === a.target_id);
    const attackerName = attacker?.name ?? "?";
    const targetName = target?.name ?? "?";
    const notes: string[] = [];
    const lines: { text: string; public: boolean }[] = [];

    if (data.outcome === "hit" && target) {
      const amount = data.damage!;
      const crit = a.critical ? " con un colpo critico" : "";
      if (amount > 0 && !(await changeHp(campaignId, user.id, target, "damage", amount))) {
        notes.push(`${target.name} non ha punti ferita: danni non applicati.`);
      }
      const type = a.damage_type ? ` da ${a.damage_type}` : "";
      if (target.kind === "pc") {
        lines.push({ text: `${attackerName} colpisce ${targetName}${crit} (${a.attack_name}): ${amount} danni${type}`, public: true });
      } else {
        // I giocatori non vedono i danni inflitti ai nemici.
        lines.push({ text: `${attackerName} colpisce ${targetName}${crit} (${a.attack_name})`, public: !target.hidden });
        lines.push({ text: `${targetName}: ${amount} danni${type}`, public: false });
      }
      if (amount > 0 && target.concentration) {
        const note = `${target.name}: TS Costituzione CD ${concentrationDc(amount)} per mantenere la concentrazione (${target.concentration}).`;
        notes.push(note);
        lines.push({ text: note, public: target.kind === "pc" });
      }
    } else if (data.outcome === "miss") {
      lines.push({ text: `${attackerName} manca ${targetName} (${a.attack_name})`, public: !target?.hidden });
    } else if (data.outcome === "cancel") {
      lines.push({ text: `Attacco annullato: ${attackerName} → ${targetName} (${a.attack_name})`, public: true });
    }

    // Incantesimo: Azione e slot tornano solo quando tutti i raggi del lancio sono annullati.
    let refundCast = false;
    if (data.outcome === "cancel" && a.cost !== "attack") {
      if (!a.cast_id) refundCast = true;
      else {
        const { rows: others } = await getPool().query<{ n: number }>(
          "select count(*)::int as n from combat_attacks where cast_id = $1 and status <> 'cancelled'",
          [a.cast_id],
        );
        refundCast = (others[0]?.n ?? 0) === 0;
      }
      if (refundCast && a.slot_kind && a.slot_level && attacker?.character_id) {
        await refundSlot(attacker.character_id, user.id, a.slot_kind, a.slot_level, a.attack_name);
      }
    }

    await mutateCombat(a.combat_id, user.id, async (tx) => {
      if (data.outcome === "cancel" && attacker) {
        // Restituisce l'attacco solo nello stesso turno in cui è stato fatto.
        const same = tx.combat.status === "active" && tx.combat.current_turn === attacker.turn_key && tx.combat.round === a.round;
        if (same && a.cost === "attack") {
          await tx.client.query(
            `update combatants set attacks_used = greatest(0, attacks_used - 1),
                    action_used = case when attacks_used <= 1 then false else action_used end
              where id = $1`,
            [attacker.id],
          );
        } else if (same && refundCast && (a.cost === "action" || a.cost === "bonus")) {
          await tx.client.query(`update combatants set ${a.cost === "bonus" ? "bonus_used" : "action_used"} = false where id = $1`, [attacker.id]);
        }
      }
      if (data.outcome === "hit" && a.condition && target && (CONDITION_KEYS as readonly string[]).includes(a.condition)) {
        const c = tx.combatants.find((x) => x.id === target.id);
        if (c) {
          await setCombatantCondition(tx, c, a.condition, true, null);
          lines.push({ text: `${c.name}: «${conditionLabel(a.condition)}» (${a.attack_name})`, public: !c.hidden });
        }
      }
      for (const l of lines) tx.log({ kind: "attack", text: l.text, public: l.public });
    }, { allowEnded: true });
    return { notes };
  });
}

// ---------------------------------------------------------------------------
// aree d'effetto (Fase E)
// ---------------------------------------------------------------------------

const DmAreaSchema = z.object({
  casterId: z.uuid().nullable(),
  name: z.string().trim().min(1).max(120),
  shape: z.enum(AREA_SHAPES),
  size: z.number().min(0).max(1000),
  width: z.number().min(0).max(100),
  range: z.number().min(0).max(10_000),
  save: z.enum(ABILITIES),
  dc: z.number().int().min(1).max(40),
  damage: z.string().max(60),
  damageType: z.string().max(40),
  onSave: z.enum(["half", "none"]),
  aim: z.object({ x: z.number().finite(), y: z.number().finite() }),
  /** Pedine nell'area da non colpire. */
  exclude: z.array(z.uuid()).max(100).default([]),
  /** Voce del blocco (o incantesimo) del mostro: ne scala gli usi (Fase G). */
  via: z.string().min(1).max(160).nullable().default(null),
  spell: z.string().max(80).nullable().default(null),
  /** Condizione per chi fallisce il TS (incantesimi del compendio). */
  condition: z.enum(CONDITION_KEYS).nullable().default(null),
});

/** Area creata dal DM (soffio, azione di un mostro o effetto libero). I TS dei mostri si tirano subito. */
export async function dmCastArea(
  campaignId: string,
  combatId: string,
  input: z.input<typeof DmAreaSchema>,
): Promise<CombatResult<{ targets: number }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    await combatOf(campaignId, combatId);
    const data = DmAreaSchema.parse(input);
    const out = await mutateCombat(combatId, user.id, async (tx) => {
      if (tx.combat.status !== "active") throw new CombatError("Il combattimento non è iniziato.");
      const caster = data.casterId ? (tx.combatants.find((c) => c.id === data.casterId) ?? null) : null;
      if (data.casterId && !caster) throw new CombatError("Partecipante non trovato.");
      const record = caster && data.via ? await spendMonsterArea(tx, campaignId, caster.id, data.via, data.spell) : null;
      const created = await createArea(tx, {
        caster,
        name: data.name,
        shape: data.shape,
        size: data.size,
        width: data.width,
        range: data.range,
        save: data.save,
        dc: data.dc,
        damageFormula: data.damage.replace(/\s+/g, "") || "0",
        damageType: data.damageType,
        onSave: data.onSave,
        aim: data.aim,
        exclude: data.exclude,
        damageDice: null,
        checkReach: false,
        cost: "none",
        slot: null,
        userId: user.id,
        condition: data.condition,
      });
      if (record) await tx.client.query("update combat_areas set spend = $2 where id = $1", [created.id, JSON.stringify(record)]);
      return created;
    });
    await saveRoll({ campaignId, userId: user.id, characterId: null, result: out.damage, reason: `${data.name}: danni`, visibility: "dm" });
    return { targets: out.targets };
  });
}

/** Il DM tira i TS mancanti (giocatori che non rispondono) o ritira quelli indicati. */
export async function dmRollAreaSaves(campaignId: string, areaId: string, targetIds?: string[]): Promise<CombatResult> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(areaId);
    const ids = z.array(z.uuid()).max(100).optional().parse(targetIds);
    const { rows } = await getPool().query<{ combat_id: string }>(
      "select combat_id from combat_areas where id = $1 and campaign_id = $2 and status = 'pending'",
      [areaId, campaignId],
    );
    if (!rows[0]) throw new CombatError("Area già risolta o non trovata.");
    await mutateCombat(rows[0].combat_id, user.id, async (tx) => {
      const { rows: area } = await tx.client.query<{ dc: number | null; save_ability: string | null; name: string }>(
        "select dc, save_ability, name from combat_areas where id = $1",
        [areaId],
      );
      if (area[0]?.dc == null || !area[0].save_ability) throw new CombatError("Questo effetto non ha tiri salvezza.");
      const dc = area[0].dc;
      const ability = area[0].save_ability;
      const { rows: targets } = await tx.client.query<{ id: string; combatant_id: string; save_bonus: number; save_total: number | null }>(
        "select id, combatant_id, save_bonus, save_total from combat_area_targets where area_id = $1 for update",
        [areaId],
      );
      for (const t of targets) {
        if (ids ? !ids.includes(t.id) : t.save_total != null) continue;
        const r = roll(d20Formula(t.save_bonus), cryptoRng);
        const success = r.total >= dc;
        await tx.client.query(
          "update combat_area_targets set save_total = $2, save_natural = $3, save_source = 'dm', success = $4 where id = $1",
          [t.id, r.total, r.natural, success],
        );
        const c = tx.combatants.find((x) => x.id === t.combatant_id);
        const ab = ABILITY_LABEL[ability as keyof typeof ABILITY_LABEL]?.short ?? ability;
        tx.log({ kind: "save", text: `${c?.name ?? "?"}: TS ${ab} ${r.total} (${success ? "riuscito" : "fallito"}) — tirato dal DM`, public: c?.kind === "pc" });
      }
    });
    return undefined;
  });
}

const ResolveAreaSchema = z.object({
  outcome: z.enum(["apply", "cancel"]),
  /** Danni finali per bersaglio (già con TS e resistenze; il DM può cambiarli). */
  targets: z
    .array(z.object({ id: z.uuid(), damage: z.number().int().min(0).max(9999), success: z.boolean().nullable().optional() }))
    .max(100)
    .default([]),
});

/** Applica i danni dell'area ai bersagli, oppure la annulla (slot e Azione tornano a chi l'ha creata). */
export async function resolveArea(
  campaignId: string,
  areaId: string,
  input: z.input<typeof ResolveAreaSchema>,
): Promise<CombatResult<{ notes: string[] }>> {
  return guard(async () => {
    const user = await dm(campaignId);
    uuid.parse(areaId);
    const data = ResolveAreaSchema.parse(input);
    const { rows } = await getPool().query<{
      combat_id: string;
      caster_id: string | null;
      round: number;
      name: string;
      kind: "area" | "save" | "auto" | "heal";
      condition: string | null;
      damage_type: string;
      slot_kind: "slot" | "pact" | null;
      slot_level: number | null;
      cost: "action" | "bonus" | "attack" | "none";
      spend: SpendRecord | null;
    }>(
      `update combat_areas set status = $3, resolved_at = now()
        where id = $1 and campaign_id = $2 and status = 'pending'
        returning combat_id, caster_id, round, name, kind, condition, damage_type, slot_kind, slot_level, cost, spend`,
      [areaId, campaignId, data.outcome === "apply" ? "applied" : "cancelled"],
    );
    const a = rows[0];
    if (!a) throw new CombatError("Area già risolta o non trovata.");

    const all = await loadCombatants(getPool(), a.combat_id);
    const caster = a.caster_id ? all.find((c) => c.id === a.caster_id) : undefined;
    const notes: string[] = [];
    const lines: { text: string; public: boolean }[] = [];
    /** Bersagli che subiscono la condizione (TS fallito o non tirato). */
    const conditioned: string[] = [];

    if (data.outcome === "apply" && a.kind === "heal") {
      const { rows: targets } = await getPool().query<{ id: string; combatant_id: string }>(
        "select id, combatant_id from combat_area_targets where area_id = $1",
        [areaId],
      );
      for (const t of targets) {
        const c = all.find((x) => x.id === t.combatant_id);
        const amount = data.targets.find((x) => x.id === t.id)?.damage ?? 0;
        if (!c) continue;
        await getPool().query("update combat_area_targets set damage_applied = $2 where id = $1", [t.id, amount]);
        if (amount > 0 && !(await changeHp(campaignId, user.id, c, "heal", amount))) {
          notes.push(`${c.name} non ha punti ferita: cure non applicate.`);
        }
        lines.push({
          text: `${c.name} recupera ${amount} PF (${a.name})`,
          public: c.kind === "pc" || !c.hidden,
        });
      }
    } else if (data.outcome === "apply") {
      const { rows: targets } = await getPool().query<{ id: string; combatant_id: string; success: boolean | null }>(
        "select id, combatant_id, success from combat_area_targets where area_id = $1",
        [areaId],
      );
      const hitNames: string[] = [];
      for (const t of targets) {
        const c = all.find((x) => x.id === t.combatant_id);
        const amount = data.targets.find((x) => x.id === t.id)?.damage ?? 0;
        if (!c) continue;
        await getPool().query("update combat_area_targets set damage_applied = $2 where id = $1", [t.id, amount]);
        // Il DM può aver corretto l'esito del TS: vale quello inviato.
        const failed = !(data.targets.find((x) => x.id === t.id)?.success ?? t.success ?? false);
        if (a.condition && a.kind !== "auto" && failed) conditioned.push(c.id);
        if (!c.hidden) hitNames.push(c.name);
        if (amount > 0 && !(await changeHp(campaignId, user.id, c, "damage", amount))) {
          notes.push(`${c.name} non ha punti ferita: danni non applicati.`);
        }
        const type = a.damage_type ? ` da ${a.damage_type}` : "";
        // Numeri pubblici solo per i PG.
        if (amount > 0 || a.kind === "area" || a.kind === "auto") {
          lines.push({ text: `${c.name}: ${amount} danni${type} (${a.name})`, public: c.kind === "pc" });
        }
        if (amount > 0 && c.concentration) {
          const note = `${c.name}: TS Costituzione CD ${concentrationDc(amount)} per mantenere la concentrazione (${c.concentration}).`;
          notes.push(note);
          lines.push({ text: note, public: c.kind === "pc" });
        }
      }
      lines.unshift({ text: `${a.name} colpisce ${hitNames.join(", ") || "nessuno"}`, public: true });
    } else {
      lines.push({ text: `${a.name} annullato`, public: true });
      if (a.slot_kind && a.slot_level && caster?.character_id) {
        await refundSlot(caster.character_id, user.id, a.slot_kind, a.slot_level, a.name);
      }
    }

    await mutateCombat(a.combat_id, user.id, async (tx) => {
      // Mostro: l'uso (Ricarica, X/Giorno, leggendaria) torna disponibile.
      if (data.outcome === "cancel" && caster && a.spend) await refundSpend(tx, caster.id, a.spend);
      if (data.outcome === "cancel" && caster && a.cost !== "none") {
        const same = tx.combat.status === "active" && tx.combat.current_turn === caster.turn_key && tx.combat.round === a.round;
        if (same) {
          if (a.cost === "attack") {
            await tx.client.query(
              `update combatants set attacks_used = greatest(0, attacks_used - 1),
                      action_used = case when attacks_used <= 1 then false else action_used end where id = $1`,
              [caster.id],
            );
          } else {
            await tx.client.query(`update combatants set ${a.cost === "bonus" ? "bonus_used" : "action_used"} = false where id = $1`, [caster.id]);
          }
        }
      }
      if (a.condition && (CONDITION_KEYS as readonly string[]).includes(a.condition)) {
        for (const id of conditioned) {
          const c = tx.combatants.find((x) => x.id === id);
          if (!c) continue;
          await setCombatantCondition(tx, c, a.condition, true, null);
          lines.push({ text: `${c.name}: «${conditionLabel(a.condition)}» (${a.name})`, public: !c.hidden });
        }
      }
      for (const l of lines) tx.log({ kind: "area", text: l.text, public: l.public });
    }, { allowEnded: true });
    return { notes };
  });
}
