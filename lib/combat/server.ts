// Combattimento a turni, lato server.
//
// Nota: queste funzioni non controllano i permessi. Chi le chiama deve averli
// già verificati (DM della campagna o giocatore del personaggio).

import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/pool";
import { publish } from "@/lib/live/bus";
import { exhaustionSpeedPenaltyCells } from "@/lib/rules/dnd5e/core";
import { hpStatus } from "@/lib/rules/dnd5e/hp";
import { computeStatblock, readStatblock } from "@/lib/rules/dnd5e/statblock";
import { computeSheet } from "@/lib/rules/dnd5e/compute";
import { readSheet } from "@/lib/rules/dnd5e/sheet";
import { conditionLabel } from "@/lib/rules/dnd5e/core";
import {
  buildTurns,
  movementLeft,
  moveCostCells,
  nextTurn,
  previousTurn,
  readTimers,
  tickTimers,
  type Turn,
} from "./rules";
import { cantripTier, multiplyDice, parseAreaAction } from "./area";
import { kitSpellNames, pendingRecharges, readMonsterKit, readUses, type MonsterSpellInfo } from "./monster";
import { roll } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import { spellsByEnglishName } from "@/lib/spells/server";
import type {
  CombatArea,
  CombatAreaTarget,
  CombatAttack,
  CombatLogEntry,
  CombatRow,
  CombatantRow,
  DmCombatState,
  DmCombatant,
  MyAreaOption,
  MyAttack,
  MyAttackOption,
  MySave,
  MySpellOption,
  PublicArea,
  MyCombatant,
  PublicCombatState,
  PublicCombatant,
} from "./types";

/** Errore "atteso", con un messaggio da mostrare all'utente. */
export class CombatError extends Error {}

type Db = PoolClient | ReturnType<typeof getPool>;

export async function openCombat(db: Db, mapId: string, forUpdate = false) {
  const { rows } = await db.query<CombatRow>(
    `select * from combats where map_id = $1 and status <> 'ended'${forUpdate ? " for update" : ""}`,
    [mapId],
  );
  return rows[0] ?? null;
}

export async function combatById(db: Db, combatId: string, forUpdate = false) {
  const { rows } = await db.query<CombatRow>(`select * from combats where id = $1${forUpdate ? " for update" : ""}`, [
    combatId,
  ]);
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// lettura dei partecipanti con PF, condizioni e statistiche
// ---------------------------------------------------------------------------

type JoinedRow = CombatantRow & {
  t_image: string | null;
  t_color: string | null;
  t_hp_current: number | null;
  t_hp_max: number | null;
  t_hp_temp: number | null;
  t_conditions: string[] | null;
  ch_image: string | null;
  ch_hp_current: number | null;
  ch_hp_max: number | null;
  ch_hp_temp: number | null;
  ch_conditions: string[] | null;
  ch_speed: number | null;
  ch_exhaustion: number | null;
  ch_ac: number | null;
  ch_death_saves: { successes: number; failures: number } | null;
  n_image: string | null;
  statblock: unknown;
  has_player: boolean;
};

export async function loadCombatants(db: Db, combatId: string): Promise<DmCombatant[]> {
  const { rows } = await db.query<JoinedRow>(
    `select c.*,
            t.image_url as t_image, t.color as t_color, t.hp_current as t_hp_current, t.hp_max as t_hp_max,
            t.hp_temp as t_hp_temp, t.conditions as t_conditions,
            ch.image_url as ch_image, ch.hp_current as ch_hp_current, ch.hp_max as ch_hp_max, ch.hp_temp as ch_hp_temp,
            ch.conditions as ch_conditions, ch.speed as ch_speed, ch.exhaustion as ch_exhaustion,
            ch.armor_class as ch_ac, ch.death_saves as ch_death_saves,
            n.image_url as n_image,
            coalesce(n.statblock, nm.statblock, m.statblock) as statblock,
            exists (select 1 from campaign_players p where p.character_id = c.character_id) as has_player
       from combatants c
       left join map_tokens t on t.id = c.token_id
       left join characters ch on ch.id = c.character_id
       left join npcs n on n.id = c.npc_id
       left join monsters nm on nm.id = n.monster_id
       left join monsters m on m.id = c.monster_id
      where c.combat_id = $1
      order by c.created_at, c.name`,
    [combatId],
  );
  return rows.map(toDmCombatant);
}

function toDmCombatant(r: JoinedRow): DmCombatant {
  const {
    t_image,
    t_color,
    t_hp_current,
    t_hp_max,
    t_hp_temp,
    t_conditions,
    ch_image,
    ch_hp_current,
    ch_hp_max,
    ch_hp_temp,
    ch_conditions,
    ch_speed,
    ch_exhaustion,
    ch_ac,
    ch_death_saves,
    n_image,
    statblock,
    has_player,
    ...row
  } = r;
  const base: CombatantRow = {
    ...row,
    condition_timers: readTimers(row.condition_timers),
    action_uses: readUses(row.action_uses),
    legendary_used: row.legendary_used ?? 0,
  };
  const sb = statblock ? readStatblock(statblock) : null;
  const computed = sb ? computeStatblock(sb) : null;

  if (row.character_id && ch_hp_max != null) {
    const hp = { current: ch_hp_current ?? 0, max: ch_hp_max, temp: ch_hp_temp ?? 0 };
    const deathSaves = ch_death_saves ?? { successes: 0, failures: 0 };
    return {
      ...base,
      kind: "pc",
      image_url: ch_image ?? t_image,
      color: t_color,
      hp,
      death_saves: deathSaves,
      conditions: ch_conditions ?? [],
      ac: ch_ac,
      speed_cells: Math.max(0, (ch_speed ?? 6) - exhaustionSpeedPenaltyCells(ch_exhaustion ?? 0)),
      xp: 0,
      defenses: null,
      saves: null,
      area_actions: [],
      monster: null,
      has_player,
      status: hpStatus({ current: hp.current, max: hp.max, deathSaves }),
    };
  }

  const hp = t_hp_max != null ? { current: t_hp_current ?? t_hp_max, max: t_hp_max, temp: t_hp_temp ?? 0 } : null;
  return {
    ...base,
    kind: row.monster_id ? "monster" : row.npc_id ? "npc" : "other",
    image_url: t_image ?? n_image,
    color: t_color,
    hp,
    death_saves: null,
    conditions: t_conditions ?? [],
    ac: sb?.ac ?? null,
    speed_cells: row.speed,
    xp: computed?.xp ?? 0,
    defenses: sb ? { vulnerabilities: sb.vulnerabilities, resistances: sb.resistances, immunities: sb.immunities } : null,
    saves: computed?.saves ?? null,
    area_actions: sb
      ? [...sb.actions, ...sb.bonusActions, ...sb.legendaryActions].flatMap((e) => {
          const parsed = parseAreaAction(e.desc.replace(/[*_]/g, ""));
          return parsed ? [{ ...parsed, name: e.name }] : [];
        })
      : [],
    monster: sb ? readMonsterKit(sb) : null,
    has_player: false,
    status: hp ? hpStatus({ current: hp.current, max: hp.max }) : null,
  };
}

/** Velocità in caselle di un blocco statistiche: a terra o in volo, la maggiore. */
export function statblockSpeedCells(raw: unknown) {
  const sb = readStatblock(raw);
  return Math.floor(Math.max(sb.speed.walk, sb.speed.fly) / 5);
}

// ---------------------------------------------------------------------------
// modifiche (transazione + versione)
// ---------------------------------------------------------------------------

export interface LogLine {
  kind: string;
  text: string;
  public?: boolean;
}

export interface CombatTx {
  client: PoolClient;
  combat: CombatRow;
  combatants: DmCombatant[];
  turns: Turn<DmCombatant>[];
  log: (line: LogLine) => void;
  /** Personaggi modificati (si avvisano le loro schede dopo il commit). */
  touchedCharacters: Set<string>;
  /** La mappa è cambiata (token: condizioni, visibilità…). */
  touchMap: () => void;
}

/**
 * Modifica un combattimento in una transazione: blocca la riga, controlla la
 * versione (se indicata), esegue la funzione, incrementa la versione, scrive
 * il registro e avvisa gli schermi dopo il commit.
 */
export async function mutateCombat<T>(
  combatId: string,
  userId: string | null,
  fn: (tx: CombatTx) => Promise<T> | T,
  opts: { expectVersion?: number; allowEnded?: boolean } = {},
): Promise<T> {
  const client = await getPool().connect();
  const lines: LogLine[] = [];
  const touchedCharacters = new Set<string>();
  let mapTouched = false;
  let combat: CombatRow;
  let result: T;
  try {
    await client.query("begin");
    const c = await combatById(client, combatId, true);
    if (!c) throw new CombatError("Combattimento non trovato.");
    if (c.status === "ended" && !opts.allowEnded) throw new CombatError("Il combattimento è già terminato.");
    if (opts.expectVersion != null && opts.expectVersion !== c.version) {
      throw new CombatError("Il combattimento è appena cambiato: riprova.");
    }
    combat = c;
    const combatants = await loadCombatants(client, combatId);
    result = await fn({
      client,
      combat,
      combatants,
      turns: buildTurns(combatants),
      log: (line) => lines.push(line),
      touchedCharacters,
      touchMap: () => {
        mapTouched = true;
      },
    });
    await client.query("update combats set version = version + 1 where id = $1", [combatId]);
    for (const l of lines) {
      await client.query("insert into combat_log (combat_id, user_id, kind, text, public) values ($1, $2, $3, $4, $5)", [
        combatId,
        userId,
        l.kind,
        l.text,
        l.public ?? false,
      ]);
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await publish({ campaignId: combat.campaign_id, mapId: combat.map_id, kind: "combat" });
  for (const characterId of touchedCharacters) {
    await publish({ campaignId: combat.campaign_id, kind: "sheet", characterId });
  }
  if (mapTouched) await publish({ campaignId: combat.campaign_id, mapId: combat.map_id, kind: "tokens" });
  return result;
}

// ---------------------------------------------------------------------------
// condizioni (stanno su token o personaggio; le durate sul partecipante)
// ---------------------------------------------------------------------------

export async function setCombatantCondition(
  tx: CombatTx,
  c: DmCombatant,
  key: string,
  on: boolean,
  rounds: number | null,
) {
  if (c.character_id) {
    await tx.client.query(
      on
        ? "update characters set conditions = array_append(array_remove(conditions, $2), $2) where id = $1"
        : "update characters set conditions = array_remove(conditions, $2) where id = $1",
      [c.character_id, key],
    );
    tx.touchedCharacters.add(c.character_id);
  } else if (c.token_id) {
    await tx.client.query(
      on
        ? "update map_tokens set conditions = array_append(array_remove(conditions, $2), $2) where id = $1"
        : "update map_tokens set conditions = array_remove(conditions, $2) where id = $1",
      [c.token_id, key],
    );
    tx.touchMap();
  }
  const timers = c.condition_timers.filter((t) => t.key !== key);
  if (on && rounds != null && rounds > 0) timers.push({ key, rounds });
  await tx.client.query("update combatants set condition_timers = $2 where id = $1", [c.id, JSON.stringify(timers)]);
  c.condition_timers = timers;
}

// ---------------------------------------------------------------------------
// turni
// ---------------------------------------------------------------------------

async function resetTurnResources(tx: CombatTx, turnKey: string) {
  await tx.client.query(
    `update combatants set movement_used = 0, dashed = false, action_used = false, bonus_used = false, reaction_used = false,
            attacks_used = 0, legendary_used = 0
      where combat_id = $1 and turn_key = $2`,
    [tx.combat.id, turnKey],
  );
  // Ricarica: a inizio turno si tira un d6 per ogni azione già usata (Fase G).
  for (const c of tx.combatants.filter((x) => x.turn_key === turnKey && x.monster && !x.defeated)) {
    c.legendary_used = 0;
    const due = pendingRecharges(c.monster!, c.action_uses);
    if (due.length === 0) continue;
    const uses = { ...c.action_uses };
    for (const e of due) {
      const r = roll("1d6", cryptoRng);
      const ok = r.total >= e.usage.min;
      if (ok) delete uses[e.key];
      tx.log({ kind: "recharge", text: `${c.name}: ${e.name} ${ok ? "si ricarica" : "non si ricarica"} (d6: ${r.total})`, public: false });
    }
    await tx.client.query("update combatants set action_uses = $2 where id = $1", [c.id, JSON.stringify(uses)]);
    c.action_uses = uses;
  }
}

/** Fine del turno: scalano le durate delle condizioni dei suoi partecipanti. */
async function endTurnEffects(tx: CombatTx, turnKey: string) {
  const members = tx.combatants.filter((c) => c.turn_key === turnKey);
  for (const c of members) {
    if (c.condition_timers.length === 0) continue;
    const { timers, expired } = tickTimers(c.condition_timers);
    await tx.client.query("update combatants set condition_timers = $2 where id = $1", [c.id, JSON.stringify(timers)]);
    c.condition_timers = timers;
    for (const key of expired) {
      await setCombatantCondition(tx, c, key, false, null);
      tx.log({ kind: "condition", text: `${c.name}: termina «${conditionLabel(key)}»`, public: !c.hidden });
    }
  }
}

function turnLabel(tx: CombatTx, key: string) {
  const turn = tx.turns.find((t) => t.key === key);
  if (!turn) return "?";
  const names = turn.members.filter((m) => !m.defeated).map((m) => m.name);
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} e altri ${names.length - 2}` : names.join(", ");
}

function turnHidden(tx: CombatTx, key: string) {
  const turn = tx.turns.find((t) => t.key === key);
  return !turn || turn.members.every((m) => m.hidden);
}

/** Passa al turno successivo (o precedente). */
export async function advanceTurn(tx: CombatTx, dir: 1 | -1) {
  if (tx.combat.status !== "active") throw new CombatError("Il combattimento non è iniziato.");
  const ptr = { round: tx.combat.round, current: tx.combat.current_turn };
  let next: { round: number; current: string | null };
  if (dir === 1) {
    if (ptr.current) await endTurnEffects(tx, ptr.current);
    next = nextTurn(tx.turns, ptr);
  } else {
    next = previousTurn(tx.turns, ptr);
  }
  if (next.current === ptr.current && next.round === ptr.round) {
    if (dir === 1) throw new CombatError("Nessuno può agire: tutti i partecipanti sono sconfitti.");
    return;
  }
  if (dir === 1 && next.current) await resetTurnResources(tx, next.current);
  await tx.client.query("update combats set round = $2, current_turn = $3 where id = $1", [
    tx.combat.id,
    next.round,
    next.current,
  ]);
  if (next.round !== ptr.round && dir === 1) tx.log({ kind: "round", text: `Round ${next.round}`, public: true });
  if (next.current) {
    tx.log({
      kind: "turn",
      text: `${dir === 1 ? "Turno di" : "Si torna al turno di"} ${turnLabel(tx, next.current)}`,
      public: !turnHidden(tx, next.current),
    });
  }
  tx.combat.round = next.round;
  tx.combat.current_turn = next.current;
}

/** Inizia il combattimento: round 1, primo turno. */
export async function beginCombat(tx: CombatTx) {
  if (tx.combat.status !== "setup") throw new CombatError("Il combattimento è già iniziato.");
  if (tx.combatants.length === 0) throw new CombatError("Aggiungi almeno un partecipante.");
  const next = nextTurn(tx.turns, { round: 0, current: null });
  if (!next.current) throw new CombatError("Nessuno può agire.");
  await resetTurnResources(tx, next.current);
  await tx.client.query(
    "update combats set status = 'active', round = 1, current_turn = $2, started_at = now() where id = $1",
    [tx.combat.id, next.current],
  );
  tx.combat.status = "active";
  tx.log({ kind: "start", text: "Inizia il combattimento! Round 1", public: true });
  tx.log({ kind: "turn", text: `Turno di ${turnLabel(tx, next.current)}`, public: !turnHidden(tx, next.current) });
}

/** Partecipanti nel turno attuale. */
export function currentMembers(combat: CombatRow, combatants: DmCombatant[]) {
  if (combat.status !== "active" || !combat.current_turn) return [];
  return combatants.filter((c) => c.turn_key === combat.current_turn);
}

// ---------------------------------------------------------------------------
// movimento in combattimento
// ---------------------------------------------------------------------------

/**
 * Movimento di un token durante un combattimento attivo sulla sua mappa.
 *   - non partecipa → nessun vincolo;
 *   - giocatore: solo nel proprio turno e entro il movimento rimasto (si scala);
 *   - DM: sempre consentito; si scala solo per i mostri di turno (informativo).
 * Da chiamare dentro una transazione: blocca combattimento e partecipante.
 */
export async function chargeMovement(
  client: PoolClient,
  input: { mapId: string; tokenId: string; cost: number; by: "player" | "dm" },
): Promise<{ ok: true; combatId: string | null } | { ok: false; error: string }> {
  const combat = await openCombat(client, input.mapId, true);
  if (!combat || combat.status !== "active") return { ok: true, combatId: null };
  const { rows } = await client.query<CombatantRow>(
    "select * from combatants where combat_id = $1 and token_id = $2 for update",
    [combat.id, input.tokenId],
  );
  const me = rows[0];
  if (!me) return { ok: true, combatId: null };

  const myTurn = combat.current_turn === me.turn_key;
  if (input.by === "dm") {
    if (!myTurn || me.character_id || input.cost <= 0) return { ok: true, combatId: null };
    await client.query("update combatants set movement_used = movement_used + $2 where id = $1", [me.id, input.cost]);
    return { ok: true, combatId: combat.id };
  }

  if (!myTurn) return { ok: false, error: "Non è il tuo turno: aspetta il tuo turno per muoverti." };
  if (me.defeated) return { ok: false, error: "Sei fuori combattimento." };
  const [full] = (await loadCombatants(client, combat.id)).filter((c) => c.id === me.id);
  const left = movementLeft({
    speed: full.speed_cells,
    dashed: me.dashed,
    conditions: full.conditions,
    used: me.movement_used,
  });
  if (input.cost > left) {
    return {
      ok: false,
      error: left === 0 ? "Hai finito il movimento di questo turno." : `Troppo lontano: ti restano ${fmtCells(left)}.`,
    };
  }
  await client.query("update combatants set movement_used = movement_used + $2 where id = $1", [me.id, input.cost]);
  return { ok: true, combatId: combat.id };
}

export function fmtCells(n: number) {
  const v = Math.round(n * 10) / 10;
  return `${String(v).replace(".", ",")} ${v === 1 ? "casella" : "caselle"}`;
}

// ---------------------------------------------------------------------------
// stato per gli schermi
// ---------------------------------------------------------------------------

const LOG_LIMIT = 60;

async function loadLog(combatId: string, publicOnly: boolean) {
  const { rows } = await getPool().query<CombatLogEntry>(
    `select l.id, l.kind, l.text, l.public, coalesce(u.username, u.email) as user_name, l.created_at
       from combat_log l left join users u on u.id = l.user_id
      where l.combat_id = $1 ${publicOnly ? "and l.public" : ""}
      order by l.created_at desc, l.id desc
      limit ${LOG_LIMIT}`,
    [combatId],
  );
  return rows;
}

export async function dmCombatState(mapId: string): Promise<DmCombatState> {
  const pool = getPool();
  const combat = await openCombat(pool, mapId);
  if (!combat) return { combat: null, combatants: [], turns: [], log: [], attacks: [], areas: [], monsterSpells: {} };
  const [combatants, log, attacks, areas] = await Promise.all([
    loadCombatants(pool, combat.id),
    loadLog(combat.id, false),
    pool
      .query<CombatAttack>("select * from combat_attacks where combat_id = $1 and status = 'pending' order by created_at", [combat.id])
      .then((r) => r.rows),
    loadPendingAreas(pool, combat.id),
  ]);
  return {
    combat,
    combatants,
    turns: buildTurns(combatants).map((t) => ({
      key: t.key,
      initiative: t.initiative,
      memberIds: t.members.map((m) => m.id),
    })),
    log,
    attacks,
    areas,
    monsterSpells: await monsterSpellInfo(combat.campaign_id, combatants),
  };
}

/** Incantesimi citati nei blocchi dei partecipanti, cercati nel compendio (libreria della campagna, poi SRD). */
export async function monsterSpellInfo(campaignId: string, combatants: DmCombatant[]): Promise<Record<string, MonsterSpellInfo>> {
  const names = new Set<string>();
  for (const c of combatants) if (c.monster) for (const n of kitSpellNames(c.monster)) names.add(n);
  if (names.size === 0) return {};
  const found = await spellsByEnglishName(campaignId, [...names]);
  const out: Record<string, MonsterSpellInfo> = {};
  for (const [name, s] of found) {
    out[name] = { ref: s.ref, name: s.name, nameEn: s.nameEn, level: s.level, concentration: s.concentration, area: s.area, effect: s.effect };
  }
  return out;
}

const EMPTY_PUBLIC: PublicCombatState = {
  combat: null,
  order: [],
  currentTokenIds: [],
  mine: [],
  myTurn: false,
  log: [],
  myAttacks: [],
  areas: [],
  mySaves: [],
};

export interface CharacterCombatOptions {
  options: MyAttackOption[];
  perAction: number;
  areas: MyAreaOption[];
  spells: MySpellOption[];
  slots: { level: number; left: number }[];
  pact: { level: number; left: number } | null;
  /** Modificatori dei tiri salvezza (con l'indebolimento). */
  saves: Record<string, number>;
}

/** Attacchi, aree, slot e TS della scheda di ciascun personaggio, già calcolati. */
export async function characterAttackOptions(db: Db, characterIds: string[]) {
  const out = new Map<string, CharacterCombatOptions>();
  if (characterIds.length === 0) return out;
  const { rows } = await db.query<{ id: string; sheet: unknown; speed: number; exhaustion: number }>(
    "select id, sheet, speed, exhaustion from characters where id = any($1)",
    [characterIds],
  );
  for (const r of rows) {
    const sheet = readSheet(r.sheet);
    const comp = computeSheet(sheet, { speed: r.speed, exhaustion: r.exhaustion });
    const casterOf = (classId: string | null) => comp.spellcasting.find((c) => c.classId === classId) ?? comp.spellcasting[0];
    const spellDc = (classId: string | null) => casterOf(classId)?.saveDc ?? null;
    const areas: MyAreaOption[] = [];
    const spells: MySpellOption[] = [];
    for (const sp of sheet.spellcasting.spells) {
      if (!sp.effect || sp.area) continue;
      const e = sp.effect;
      const caster = casterOf(sp.classId);
      const tier = sp.level === 0 ? cantripTier(comp.totalLevel) : 1;
      let damage = e.damage.replace(/\s+/g, "");
      if (damage && e.cantripScaling && tier > 1) damage = multiplyDiceSafe(damage, tier);
      const mod = caster ? comp.modifiers[caster.ability] : 0;
      if (damage && e.addAbility && mod) damage = `${damage}${mod > 0 ? "+" : ""}${mod}`;
      spells.push({
        id: sp.id,
        name: sp.name || "Incantesimo",
        level: sp.level,
        kind: e.kind,
        attackKind: e.attackKind,
        range: e.range,
        count: e.countScaling && sp.level === 0 ? e.count * tier : e.count,
        countUpcast: e.countUpcast,
        toHit: caster?.attack ?? comp.proficiencyBonus,
        save: e.save,
        dc: e.dc === "fixed" ? e.dcFixed : (caster?.saveDc ?? e.dcFixed),
        damage,
        damageType: e.damageType,
        upcastDice: e.upcastDice,
        onSave: e.onSave,
        condition: e.condition,
        castTime: e.castTime,
        concentration: sp.concentration,
      });
    }
    for (const sp of sheet.spellcasting.spells) {
      if (!sp.area) continue;
      const a = sp.area;
      const dc = a.dc === "fixed" ? a.dcFixed : (spellDc(sp.classId) ?? a.dcFixed);
      const factor = sp.level === 0 && a.cantripScaling ? cantripTier(comp.totalLevel) : 1;
      areas.push({
        source: "spell",
        id: sp.id,
        name: sp.name || "Incantesimo",
        shape: a.shape,
        size: a.size,
        width: a.width,
        range: a.range,
        save: a.save,
        dc,
        damage: factor > 1 ? multiplyDiceSafe(a.damage, factor) : a.damage,
        damageType: a.damageType,
        onSave: a.onSave,
        castTime: a.castTime,
        level: sp.level,
        upcastDice: a.upcastDice,
        concentration: sp.concentration,
        condition: a.condition,
      });
    }
    for (const at of sheet.attacks) {
      if (!at.area) continue;
      const a = at.area;
      const dc =
        a.dc === "fixed"
          ? a.dcFixed
          : a.dc === "spell"
            ? (spellDc(null) ?? a.dcFixed)
            : 8 + comp.proficiencyBonus + comp.modifiers[at.ability];
      areas.push({
        source: "attack",
        id: at.id,
        name: at.name || "Attacco",
        shape: a.shape,
        size: a.size,
        width: a.width,
        range: a.range,
        save: a.save,
        dc,
        damage: a.damage,
        damageType: a.damageType || at.damageType,
        onSave: a.onSave,
        castTime: a.castTime,
        level: null,
        upcastDice: "",
        concentration: false,
        condition: a.condition,
      });
    }
    out.set(r.id, {
      perAction: sheet.attacksPerAction,
      options: sheet.attacks
        .filter((a) => !a.area)
        .map((a) => {
          const v = comp.attacks.find((x) => x.id === a.id)!;
          return {
            id: a.id,
            name: a.name || "Attacco",
            toHit: v.toHit,
            damage: v.damage,
            damageType: a.damageType,
            kind: a.kind,
            reach: a.reach,
            rangeNormal: a.rangeNormal,
            rangeLong: a.rangeLong,
          };
        }),
      areas,
      spells,
      slots: comp.slots.map((x) => ({ level: x.level, left: Math.max(0, x.max - x.used) })),
      pact: comp.pact.count > 0 ? { level: comp.pact.level, left: Math.max(0, comp.pact.count - comp.pact.used) } : null,
      saves: Object.fromEntries(Object.entries(comp.saves).map(([k, v]) => [k, v.modifier])),
    });
  }
  return out;
}

function multiplyDiceSafe(formula: string, factor: number) {
  try {
    return multiplyDice(formula, factor);
  } catch {
    return formula;
  }
}

/** Aree in attesa di un combattimento, con i bersagli. */
export async function loadPendingAreas(db: Db, combatId: string): Promise<CombatArea[]> {
  const { rows: areas } = await db.query<Omit<CombatArea, "targets">>(
    "select * from combat_areas where combat_id = $1 and status = 'pending' order by created_at",
    [combatId],
  );
  if (areas.length === 0) return [];
  const { rows: targets } = await db.query<CombatAreaTarget & { area_id: string }>(
    "select * from combat_area_targets where area_id = any($1)",
    [areas.map((a) => a.id)],
  );
  return areas.map((a) => ({
    ...a,
    targets: targets
      .filter((t) => t.area_id === a.id)
      .map((t) => ({
        id: t.id,
        combatant_id: t.combatant_id,
        save_bonus: t.save_bonus,
        save_total: t.save_total,
        save_natural: t.save_natural,
        save_source: t.save_source,
        success: t.success,
        multiplier: t.multiplier,
        hits: t.hits,
        damage_total: t.damage_total,
        damage_formula: t.damage_formula,
      })),
  }));
}

/**
 * Stato per telefoni (characterIds = personaggi del giocatore) e proiettore
 * (nessun personaggio). Solo partecipanti rivelati, niente statistiche dei mostri.
 */
export async function publicCombatState(
  mapId: string | null,
  characterIds: string[],
  audience: "player" | "table" = "player",
): Promise<PublicCombatState> {
  if (!mapId) return EMPTY_PUBLIC;
  const pool = getPool();
  const combat = await openCombat(pool, mapId);
  if (!combat) return EMPTY_PUBLIC;
  const [combatants, log] = await Promise.all([loadCombatants(pool, combat.id), loadLog(combat.id, true)]);
  const mineSet = new Set(characterIds);

  const toPublic = (c: DmCombatant): PublicCombatant => ({
    id: c.id,
    name: c.name,
    image_url: c.image_url,
    color: c.color,
    token_id: c.token_id,
    party: c.kind === "pc",
    mine: !!c.character_id && mineSet.has(c.character_id),
    defeated: c.defeated,
    // Lo stato dei nemici resta al DM e al proiettore.
    status: c.kind === "pc" || audience === "table" ? c.status : null,
    hp: c.kind === "pc" && c.hp ? { current: c.hp.current, max: c.hp.max } : null,
    conditions: c.conditions,
  });

  const order = buildTurns(combatants)
    .map((t) => ({
      key: t.key,
      initiative: t.initiative,
      members: t.members.filter((m) => !m.hidden).map(toPublic),
    }))
    .filter((t) => t.members.length > 0);

  const visibleCurrent = order.find((t) => t.key === combat.current_turn);
  const current = combat.status === "active" && visibleCurrent ? combat.current_turn : null;

  const mineRows = combatants.filter((c) => c.character_id && mineSet.has(c.character_id));
  const [options, myAttacks, pendingAreas] = await Promise.all([
    characterAttackOptions(pool, [...new Set(mineRows.map((c) => c.character_id!))]),
    mineRows.length
      ? pool
          .query<MyAttack>(
            `select a.id, a.attacker_id, a.attack_name, t.name as target_name, a.status, a.critical, a.created_at
               from combat_attacks a join combatants t on t.id = a.target_id
              where a.combat_id = $1 and a.attacker_id = any($2)
              order by a.created_at desc limit 6`,
            [combat.id, mineRows.map((c) => c.id)],
          )
          .then((r) => r.rows)
      : Promise.resolve([] as MyAttack[]),
    loadPendingAreas(pool, combat.id),
  ]);

  const mine: MyCombatant[] = mineRows
    .map((c) => ({
      id: c.id,
      character_id: c.character_id!,
      name: c.name,
      initiative: c.initiative,
      initiative_bonus: c.initiative_bonus,
      speed: c.speed_cells,
      movement_used: c.movement_used,
      movement_left: movementLeft({ speed: c.speed_cells, dashed: c.dashed, conditions: c.conditions, used: c.movement_used }),
      dashed: c.dashed,
      action_used: c.action_used,
      bonus_used: c.bonus_used,
      reaction_used: c.reaction_used,
      concentration: c.concentration,
      conditions: c.conditions.map((key) => ({
        key,
        rounds: c.condition_timers.find((t) => t.key === key)?.rounds ?? null,
      })),
      token_id: c.token_id,
      attacks: options.get(c.character_id!)?.options ?? [],
      attacks_per_action: options.get(c.character_id!)?.perAction ?? 1,
      attacks_used: c.attacks_used,
      areas: options.get(c.character_id!)?.areas ?? [],
      spells: options.get(c.character_id!)?.spells ?? [],
      slots: options.get(c.character_id!)?.slots ?? [],
      pact: options.get(c.character_id!)?.pact ?? null,
    }));

  const nameOf = (id: string | null) => {
    const c = id ? combatants.find((x) => x.id === id) : null;
    return c && !c.hidden ? c.name : null;
  };
  const areas: PublicArea[] = pendingAreas.flatMap((a) =>
    a.geometry ? [{ id: a.id, name: a.name, caster_name: nameOf(a.caster_id), geometry: a.geometry }] : [],
  );
  const mineIds = new Set(mineRows.map((c) => c.id));
  const mySaves: MySave[] = pendingAreas.flatMap((a) =>
    !a.save_ability || (a.kind !== "area" && a.kind !== "save")
      ? []
      : a.targets
      .filter((t) => mineIds.has(t.combatant_id))
      .map((t) => ({
        id: t.id,
        combatant_id: t.combatant_id,
        character_name: combatants.find((c) => c.id === t.combatant_id)?.name ?? "",
        area_name: a.name,
        caster_name: nameOf(a.caster_id),
        ability: a.save_ability!,
        save_bonus: t.save_bonus,
        save_total: t.save_total,
        success: t.success,
      })),
  );

  return {
    combat: { id: combat.id, status: combat.status, round: combat.round, current_turn: current, version: combat.version },
    order,
    currentTokenIds: current
      ? (visibleCurrent?.members.filter((m) => !m.defeated && m.token_id).map((m) => m.token_id!) ?? [])
      : [],
    mine,
    myTurn: !!current && mine.some((m) => combatants.find((c) => c.id === m.id)?.turn_key === current),
    log,
    myAttacks,
    areas,
    mySaves,
  };
}

/**
 * Il DM ha spostato un token: se è un mostro di turno in un combattimento
 * attivo, il movimento si scala (solo informativo, il DM non ha limiti).
 */
export async function noteDmMove(tokenId: string, from: { x: number; y: number }) {
  const pool = getPool();
  const { rows } = await pool.query<{ map_id: string; campaign_id: string; x: number; y: number; grid_size: number }>(
    `select t.map_id, t.campaign_id, t.x, t.y, m.grid_size
       from map_tokens t join maps m on m.id = t.map_id where t.id = $1`,
    [tokenId],
  );
  const t = rows[0];
  if (!t) return;
  const cost = moveCostCells(from, t, t.grid_size);
  if (cost <= 0) return;
  const client = await pool.connect();
  let charged: string | null = null;
  try {
    await client.query("begin");
    const r = await chargeMovement(client, { mapId: t.map_id, tokenId, cost, by: "dm" });
    charged = r.ok ? r.combatId : null;
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  if (charged) await publish({ campaignId: t.campaign_id, mapId: t.map_id, kind: "combat" });
}
