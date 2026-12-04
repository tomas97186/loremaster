// Stato "live" calcolato sul server per ciascun tipo di schermo.
// I giocatori ricevono solo ciò che le loro pedine vedono: mai l'elenco dei
// muri, i token nascosti o le porte segrete.
//
// Nota: queste funzioni leggono il DB senza filtro per utente. Chi le chiama
// deve aver già verificato i permessi (vedi lib/live/access.ts).

import type { DoorState, FogMask, GameMap, MapToken, MapWall } from "@/lib/db/types";
import { getPool } from "@/lib/db/pool";
import { computeVision, isDoorVisible, isVisible, type Point, type VisionArea } from "@/lib/maps/geometry";
import { decodeFog, emptyFog, encodeFog, fogMatches, revealFog } from "@/lib/maps/fog";
import { publish, type LiveEvent } from "./bus";
import { asUnit, type DistanceUnit } from "@/lib/maps/scale";
import { hpStatus, type HpStatus } from "@/lib/rules/dnd5e/hp";
import type { DmCombatState, PublicCombatState } from "@/lib/combat/types";

export interface PublicMap {
  id: string;
  name: string;
  image_url: string | null;
  width: number;
  height: number;
  grid_size: number;
  grid_offset_x: number;
  grid_offset_y: number;
  /** Scala effettiva (della mappa o, se assente, della campagna). */
  grid_distance: number;
  grid_units: DistanceUnit;
  grid_color: string;
  grid_alpha: number;
  grid_visible: boolean;
  movement_locked: boolean;
}

export interface PublicToken {
  id: string;
  name: string;
  image_url: string | null;
  color: string | null;
  x: number;
  y: number;
  size: number;
  /** Pedina controllata da chi riceve lo stato. */
  mine: boolean;
  /** Pedina di un personaggio giocante. */
  party: boolean;
  /**
   * Stato descrittivo dei PF (Illeso / Ferito / Gravemente ferito / A terra).
   * Mai i numeri: le statistiche dei mostri non arrivano a giocatori e proiettore.
   */
  status: HpStatus | null;
}

export interface PublicDoor {
  id: string;
  a: Point;
  b: Point;
  doorState: DoorState;
}

/** Area di visione serializzabile: raggio null = illimitato (JSON non ha Infinity). */
export interface WireArea {
  origin: Point;
  radius: number | null;
  polygon: Point[];
}

export interface LiveViewState {
  map: PublicMap | null;
  tokens: PublicToken[];
  doors: PublicDoor[];
  areas: WireArea[];
  fog: FogMask | null;
}

/** PF dei personaggi con un token sulla mappa (per le barre nell'editor del DM). */
export interface PartyHp {
  hp_current: number;
  hp_max: number;
  death_saves: { successes: number; failures: number };
}

/** Stato del canale per telefoni e proiettore: mappa visibile + combattimento. */
export type PlayerLiveState = LiveViewState & { combat: PublicCombatState };

/** Stato del canale per l'editor del DM (combattimento incluso dalla route). */
export type DmLiveChannel = DmLiveState & { combat: DmCombatState };

export interface DmLiveState {
  tokens: MapToken[];
  party: Record<string, PartyHp>;
  doors: { id: string; doorState: DoorState }[];
  movement_locked: boolean;
}

const EMPTY_VIEW: LiveViewState = { map: null, tokens: [], doors: [], areas: [], fog: null };

export async function loadMap(mapId: string) {
  const pool = getPool();
  const [{ rows: maps }, { rows: tokens }, { rows: party }] = await Promise.all([
    pool.query<GameMap & { c_grid_distance: number; c_grid_units: string }>(
      `select m.*, c.grid_distance as c_grid_distance, c.grid_units as c_grid_units
         from maps m join campaigns c on c.id = m.campaign_id
        where m.id = $1`,
      [mapId],
    ),
    pool.query<MapToken>("select * from map_tokens where map_id = $1 order by created_at", [mapId]),
    pool.query<PartyHp & { id: string }>(
      `select ch.id, ch.hp_current, ch.hp_max, ch.death_saves
         from characters ch
        where ch.id in (select character_id from map_tokens where map_id = $1 and character_id is not null)`,
      [mapId],
    ),
  ]);
  const map = maps[0];
  if (!map) return null;
  const partyHp: Record<string, PartyHp> = {};
  for (const { id, ...hp } of party) partyHp[id] = hp;
  return { map, walls: (map.walls ?? []) as MapWall[], tokens, party: partyHp };
}

export async function activeMapId(campaignId: string) {
  const { rows } = await getPool().query<{ active_map_id: string | null }>(
    "select active_map_id from campaigns where id = $1",
    [campaignId],
  );
  return rows[0]?.active_map_id ?? null;
}

type LoadedMap = GameMap & { c_grid_distance: number; c_grid_units: string };

function publicMap(map: LoadedMap): PublicMap {
  return {
    id: map.id,
    name: map.name,
    image_url: map.image_url,
    width: map.width,
    height: map.height,
    grid_size: map.grid_size,
    grid_offset_x: map.grid_offset_x,
    grid_offset_y: map.grid_offset_y,
    grid_distance: map.grid_distance ?? map.c_grid_distance,
    grid_units: asUnit(map.grid_units ?? map.c_grid_units),
    grid_color: map.grid_color,
    grid_alpha: map.grid_alpha,
    grid_visible: map.grid_visible,
    movement_locked: map.movement_locked,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

function wireAreas(areas: VisionArea[]): WireArea[] {
  return areas.map((a) => ({
    origin: a.origin,
    radius: Number.isFinite(a.radius) ? a.radius : null,
    polygon: a.polygon.map((p) => ({ x: round(p.x), y: round(p.y) })),
  }));
}

/** Pedine del gruppo: token legati a un personaggio, con visione. */
function partyViewers(tokens: MapToken[]) {
  return tokens.filter((t) => t.character_id && t.vision_enabled);
}

/** Stato descrittivo dei PF di un token (personaggio o istanza di mostro/NPC). */
export function tokenStatus(t: MapToken, party: Record<string, PartyHp>): HpStatus | null {
  if (t.character_id) {
    const ch = party[t.character_id];
    return ch ? hpStatus({ current: ch.hp_current, max: ch.hp_max, deathSaves: ch.death_saves }) : null;
  }
  if (t.hp_max == null) return null;
  return hpStatus({ current: t.hp_current ?? t.hp_max, max: t.hp_max });
}

function buildView(
  map: LoadedMap,
  walls: MapWall[],
  tokens: MapToken[],
  viewers: MapToken[],
  mineCharacterIds: Set<string>,
  party: Record<string, PartyHp>,
  enemyStatus: boolean,
): LiveViewState {
  const areas = computeVision(map, walls, viewers);
  const visibleTokens = tokens.filter((t) => {
    if (t.hidden) return false;
    if (t.character_id) return true; // gli alleati sono sempre noti al gruppo
    return isVisible(t, areas);
  });
  const doors = walls
    .filter((w) => w.kind === "door" && isDoorVisible(w, areas))
    .map((w) => ({ id: w.id, a: w.a, b: w.b, doorState: w.doorState ?? "closed" }));

  return {
    map: publicMap(map),
    tokens: visibleTokens.map((t) => ({
      id: t.id,
      name: t.name,
      image_url: t.image_url,
      color: t.color,
      x: t.x,
      y: t.y,
      size: t.size,
      mine: !!t.character_id && mineCharacterIds.has(t.character_id),
      party: !!t.character_id,
      // I giocatori non vedono lo stato dei nemici (il proiettore sì).
      status: t.character_id || enemyStatus ? tokenStatus(t, party) : null,
    })),
    doors,
    areas: wireAreas(areas),
    fog: map.fog,
  };
}

/** Vista del giocatore: solo ciò che vedono le sue pedine. */
export async function playerView(mapId: string | null, characterIds: string[]): Promise<LiveViewState> {
  if (!mapId) return EMPTY_VIEW;
  const data = await loadMap(mapId);
  if (!data) return EMPTY_VIEW;
  const mine = new Set(characterIds);
  const viewers = data.tokens.filter((t) => t.character_id && mine.has(t.character_id) && t.vision_enabled);
  return buildView(data.map, data.walls, data.tokens, viewers, mine, data.party, false);
}

/** Vista del tavolo (proiettore): unione di ciò che vede tutto il gruppo. */
export async function tableView(mapId: string | null): Promise<LiveViewState> {
  if (!mapId) return EMPTY_VIEW;
  const data = await loadMap(mapId);
  if (!data) return EMPTY_VIEW;
  return buildView(data.map, data.walls, data.tokens, partyViewers(data.tokens), new Set(), data.party, true);
}

/** Aggiornamenti per l'editor del DM (token e stato porte modificati da altri). */
export async function dmView(mapId: string): Promise<DmLiveState | null> {
  const data = await loadMap(mapId);
  if (!data) return null;
  return {
    tokens: data.tokens,
    party: data.party,
    doors: data.walls
      .filter((w) => w.kind === "door" || w.kind === "secret")
      .map((w) => ({ id: w.id, doorState: w.doorState ?? "closed" })),
    movement_locked: data.map.movement_locked,
  };
}

/** Aggiunge alla nebbia esplorata ciò che il gruppo vede ora. */
export async function updateFog(mapId: string) {
  const data = await loadMap(mapId);
  if (!data) return false;
  const viewers = partyViewers(data.tokens);
  if (viewers.length === 0) return false;
  const stored = decodeFog(data.map.fog);
  const fog = fogMatches(stored, data.map) ? stored : emptyFog(data.map);
  const changed = revealFog(fog, computeVision(data.map, data.walls, viewers));
  if (!changed && fog === stored) return false;
  await getPool().query("update maps set fog = $1 where id = $2", [JSON.stringify(encodeFog(fog)), mapId]);
  return true;
}

export async function resetFog(mapId: string) {
  await getPool().query("update maps set fog = null where id = $1", [mapId]);
}

/** Da chiamare dopo ogni modifica a una mappa: aggiorna la nebbia e avvisa gli schermi collegati. */
export async function afterMapChange(campaignId: string, mapId: string, kind: LiveEvent["kind"]) {
  try {
    await updateFog(mapId);
  } finally {
    await publish({ campaignId, mapId, kind });
  }
}
