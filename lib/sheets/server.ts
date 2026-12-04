// Lettura e modifica delle schede lato server.
//
// Nota: queste funzioni non controllano i permessi. Chi le chiama deve averli
// già verificati (vedi characterAccess in lib/live/access.ts).

import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/pool";
import { publish } from "@/lib/live/bus";
import { computeSheet, legacySummary } from "@/lib/rules/dnd5e/compute";
import { readSheet, type Sheet } from "@/lib/rules/dnd5e/sheet";
import { clampExhaustion } from "@/lib/rules/dnd5e/core";
import type { RollResult } from "@/lib/dice";
import type { CharacterRole } from "@/lib/live/access";
import type { CombatCols, LogEntry, PartyMember, RollEntry, SheetCharacter, SheetLiveState } from "./types";

const CHARACTER_COLUMNS = `id, campaign_id, name, image_url, player_name, race, class, level, sheet,
  hp_current, hp_max, hp_temp, armor_class, speed, initiative_bonus, conditions, exhaustion,
  heroic_inspiration, death_saves, updated_at`;

type CharacterRow = Omit<SheetCharacter, "sheet"> & {
  sheet: unknown;
  race: string | null;
  class: string | null;
  level: number | null;
};

function toSheetCharacter(row: CharacterRow): SheetCharacter {
  const { race, class: cls, level, sheet, ...rest } = row;
  return {
    ...rest,
    death_saves: normalizeDeathSaves(row.death_saves),
    sheet: readSheet(sheet, { race, class: cls, level }),
  };
}

function normalizeDeathSaves(v: unknown) {
  const o = (v ?? {}) as { successes?: unknown; failures?: unknown };
  const n = (x: unknown) => Math.min(3, Math.max(0, Math.floor(Number(x)) || 0));
  return { successes: n(o.successes), failures: n(o.failures) };
}

export async function loadSheetCharacter(characterId: string, client?: PoolClient, forUpdate = false) {
  const db = client ?? getPool();
  const { rows } = await db.query<CharacterRow>(
    `select ${CHARACTER_COLUMNS} from characters where id = $1${forUpdate ? " for update" : ""}`,
    [characterId],
  );
  return rows[0] ? toSheetCharacter(rows[0]) : null;
}

export interface Mutation<T> {
  sheet?: Sheet;
  cols?: Partial<CombatCols>;
  /** Voce del registro: tipo e differenza (null = non registrare). */
  log?: { kind: string; diff: Record<string, unknown> } | null;
  result?: T;
}

/**
 * Modifica atomica di un personaggio: blocca la riga, applica la funzione,
 * ricalcola le colonne derivate, scrive il registro e avvisa gli schermi.
 * Due modifiche contemporanee (DM e giocatore) vengono eseguite in fila.
 */
export async function mutateCharacter<T>(
  characterId: string,
  userId: string,
  fn: (current: SheetCharacter) => Mutation<T> | Promise<Mutation<T>>,
): Promise<{ character: SheetCharacter; result: T | undefined }> {
  const client = await getPool().connect();
  let campaignId: string;
  let next: SheetCharacter;
  let result: T | undefined;
  try {
    await client.query("begin");
    const current = await loadSheetCharacter(characterId, client, true);
    if (!current) throw new Error("Personaggio non trovato.");
    campaignId = current.campaign_id;

    const m = await fn(current);
    result = m.result;
    const sheet = m.sheet ?? current.sheet;
    const cols: CombatCols = { ...pickCols(current), ...m.cols };

    cols.hp_max = Math.max(0, Math.floor(cols.hp_max));
    cols.hp_current = Math.min(cols.hp_max, Math.max(0, Math.floor(cols.hp_current)));
    cols.hp_temp = Math.max(0, Math.floor(cols.hp_temp));
    cols.exhaustion = clampExhaustion(cols.exhaustion);
    cols.death_saves = normalizeDeathSaves(cols.death_saves);
    cols.initiative_bonus = computeSheet(sheet, cols).initiativeBase;
    const legacy = legacySummary(sheet);

    const { rows } = await client.query<CharacterRow>(
      `update characters set
         sheet = $2, hp_current = $3, hp_max = $4, hp_temp = $5, armor_class = $6, speed = $7,
         initiative_bonus = $8, conditions = $9, exhaustion = $10, heroic_inspiration = $11,
         death_saves = $12, race = $13, class = $14, level = $15
       where id = $1
       returning ${CHARACTER_COLUMNS}`,
      [
        characterId,
        JSON.stringify(sheet),
        cols.hp_current,
        cols.hp_max,
        cols.hp_temp,
        cols.armor_class,
        cols.speed,
        cols.initiative_bonus,
        cols.conditions,
        cols.exhaustion,
        cols.heroic_inspiration,
        JSON.stringify(cols.death_saves),
        legacy.race,
        legacy.class,
        legacy.level,
      ],
    );
    next = toSheetCharacter(rows[0]);

    if (m.log) await writeLog(client, characterId, userId, m.log.kind, m.log.diff);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await publish({ campaignId, kind: "sheet", characterId });
  return { character: next, result };
}

function pickCols(c: SheetCharacter): CombatCols {
  return {
    hp_current: c.hp_current,
    hp_max: c.hp_max,
    hp_temp: c.hp_temp,
    armor_class: c.armor_class,
    speed: c.speed,
    initiative_bonus: c.initiative_bonus,
    conditions: c.conditions,
    exhaustion: c.exhaustion,
    heroic_inspiration: c.heroic_inspiration,
    death_saves: c.death_saves,
  };
}

/** Modifiche ravvicinate dello stesso utente alla scheda si uniscono in una sola voce. */
const MERGE_WINDOW_SECONDS = 120;

type DiffValue = { from: unknown; to: unknown };

async function writeLog(client: PoolClient, characterId: string, userId: string, kind: string, diff: Record<string, unknown>) {
  if (kind === "sheet") {
    const { rows } = await client.query<{ id: string; diff: Record<string, DiffValue> }>(
      `select id, diff from character_log
        where character_id = $1 and user_id = $2 and kind = 'sheet'
          and created_at > now() - make_interval(secs => $3)
        order by created_at desc limit 1`,
      [characterId, userId, MERGE_WINDOW_SECONDS],
    );
    const last = rows[0];
    if (last) {
      const merged: Record<string, unknown> = { ...last.diff };
      for (const [k, v] of Object.entries(diff as Record<string, DiffValue>)) {
        const prev = merged[k] as DiffValue | undefined;
        merged[k] = prev && typeof prev === "object" && "from" in prev ? { from: prev.from, to: v.to } : v;
      }
      await client.query("update character_log set diff = $2, created_at = now() where id = $1", [
        last.id,
        JSON.stringify(merged),
      ]);
      return;
    }
  }
  await client.query("insert into character_log (character_id, user_id, kind, diff) values ($1, $2, $3, $4)", [
    characterId,
    userId,
    kind,
    JSON.stringify(diff),
  ]);
}

/** Registra un tiro e avvisa gli schermi. */
export async function saveRoll(input: {
  campaignId: string;
  userId: string;
  characterId: string | null;
  result: RollResult;
  reason: string | null;
  visibility: "public" | "dm";
}): Promise<RollEntry> {
  const { rows } = await getPool().query<{ id: string; created_at: string }>(
    `insert into rolls (campaign_id, user_id, character_id, formula, total, detail, reason, visibility)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, created_at`,
    [
      input.campaignId,
      input.userId,
      input.characterId,
      input.result.formula,
      input.result.total,
      JSON.stringify(input.result),
      input.reason,
      input.visibility,
    ],
  );
  await publish({ campaignId: input.campaignId, kind: "roll", characterId: input.characterId });
  return {
    id: rows[0].id,
    character_id: input.characterId,
    character_name: null,
    user_name: null,
    formula: input.result.formula,
    total: input.result.total,
    detail: input.result,
    reason: input.reason,
    visibility: input.visibility,
    created_at: rows[0].created_at,
  };
}

// ---------------------------------------------------------------------------
// stato per gli schermi (SSE)
// ---------------------------------------------------------------------------

const ROLLS_LIMIT = 30;
const LOG_LIMIT = 40;

/**
 * Stato della scheda per uno schermo.
 *   dm     → scheda completa del personaggio indicato, tutti i tiri, oggetti della campagna
 *   player → scheda completa (solo se è sua: verificato dal chiamante), tiri pubblici
 *   table  → solo PF del gruppo e tiri pubblici
 */
export async function sheetLiveState(
  campaignId: string,
  role: CharacterRole | "table",
  characterId: string | null,
): Promise<SheetLiveState> {
  const pool = getPool();
  const publicOnly = role !== "dm";

  const [character, party, rolls, log, scale, items] = await Promise.all([
    characterId && role !== "table" ? loadSheetCharacter(characterId) : Promise.resolve(null),
    pool.query<PartyMember>(
      `select id, name, image_url, hp_current, hp_max, hp_temp, death_saves, conditions
         from characters where campaign_id = $1 order by name`,
      [campaignId],
    ),
    pool.query<RollEntry>(
      `select r.id, r.character_id, ch.name as character_name, coalesce(u.username, u.email) as user_name,
              r.formula, r.total, r.detail, r.reason, r.visibility, r.created_at
         from rolls r
         left join characters ch on ch.id = r.character_id
         left join users u on u.id = r.user_id
        where r.campaign_id = $1 ${publicOnly ? "and r.visibility = 'public'" : ""}
        order by r.created_at desc
        limit ${ROLLS_LIMIT}`,
      [campaignId],
    ),
    characterId && role !== "table"
      ? pool.query<LogEntry>(
          `select l.id, coalesce(u.username, u.email) as user_name, l.kind, l.diff, l.created_at
             from character_log l left join users u on u.id = l.user_id
            where l.character_id = $1
            order by l.created_at desc limit ${LOG_LIMIT}`,
          [characterId],
        )
      : Promise.resolve({ rows: [] as LogEntry[] }),
    pool.query<{ grid_distance: number; grid_units: "m" | "ft" }>(
      "select grid_distance, grid_units from campaigns where id = $1",
      [campaignId],
    ),
    role === "dm"
      ? pool.query<{ id: string; name: string }>("select id, name from items where campaign_id = $1 order by name", [
          campaignId,
        ])
      : Promise.resolve({ rows: [] as { id: string; name: string }[] }),
  ]);

  return {
    role,
    character,
    party: party.rows.map((p) => ({ ...p, death_saves: normalizeDeathSaves(p.death_saves) })),
    rolls: rolls.rows,
    log: log.rows,
    scale: scale.rows[0] ?? { grid_distance: 1.5, grid_units: "m" },
    items: items.rows,
  };
}
