"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/client";
import type { GameMap, MapToken } from "@/lib/db/types";
import { withFlash } from "@/lib/utils";
import { publish } from "@/lib/live/bus";
import { afterMapChange, resetFog } from "@/lib/live/state";
import { CONDITION_KEYS, computeStatblock, readStatblock, type Statblock } from "@/lib/rules/dnd5e";
import { snapTokenCenter } from "@/lib/maps/geometry";
import { instanceHp, mutateTokenHp, npcStatblock, tokenStatblock, type TokenHpChange } from "@/lib/monsters/server";
import type { Monster } from "@/lib/db/types";
import { importSrdMonster } from "../bestiary/actions";
import { noteDmMove } from "@/lib/combat/server";

const uuid = z.uuid();
const point = z.object({ x: z.number().finite(), y: z.number().finite() });

const wallSchema = z.object({
  id: z.string().min(1).max(64),
  a: point,
  b: point,
  kind: z.enum(["wall", "door", "secret", "window", "invisible"]),
  doorState: z.enum(["closed", "open", "locked"]).optional(),
});
const wallsSchema = z.array(wallSchema).max(20000);

const settingsSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    location_id: uuid.nullable(),
    image_url: z.string().max(2000).nullable(),
    width: z.number().int().min(100).max(30000),
    height: z.number().int().min(100).max(30000),
    grid_size: z.number().min(10).max(1000),
    grid_offset_x: z.number().finite(),
    grid_offset_y: z.number().finite(),
    /** null = usa la scala della campagna */
    grid_distance: z.number().positive().max(10000).nullable(),
    grid_units: z.enum(["m", "ft"]).nullable(),
    grid_color: z.string().regex(/^#[0-9a-f]{6}$/i),
    grid_alpha: z.number().min(0).max(1),
    grid_visible: z.boolean(),
    global_light: z.boolean(),
    movement_locked: z.boolean(),
  })
  .partial();

export type MapSettingsPatch = z.infer<typeof settingsSchema>;

const tokenSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    character_id: uuid.nullable(),
    npc_id: uuid.nullable(),
    image_url: z.string().max(2000).nullable(),
    color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable(),
    x: z.number().finite(),
    y: z.number().finite(),
    size: z.number().min(0.25).max(10),
    vision_enabled: z.boolean(),
    // in caselle
    vision_range: z.number().min(0).max(10000).nullable(),
    darkvision_range: z.number().min(0).max(10000),
    hidden: z.boolean(),
    conditions: z.array(z.enum(CONDITION_KEYS)).max(CONDITION_KEYS.length),
  })
  .partial();

export type TokenPatch = z.infer<typeof tokenSchema>;

function mapsPath(campaignId: string) {
  return `/campaigns/${campaignId}/maps`;
}

export async function createMap(campaignId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Il nome della mappa è obbligatorio.");
  const locationId = String(formData.get("location_id") ?? "") || null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maps")
    .insert({ campaign_id: campaignId, name, location_id: locationId })
    .select("id")
    .single<Pick<GameMap, "id">>();
  if (error || !data) throw new Error(error?.message ?? "Creazione non riuscita.");

  revalidatePath(mapsPath(campaignId));
  redirect(`${mapsPath(campaignId)}/${data.id}`);
}

export async function updateMapSettings(campaignId: string, mapId: string, patch: MapSettingsPatch) {
  const fields = settingsSchema.parse(patch);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("maps")
    .update(fields)
    .eq("id", mapId)
    .eq("campaign_id", campaignId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Mappa non trovata.");
  await afterMapChange(campaignId, mapId, "settings");
  if (fields.name !== undefined || fields.image_url !== undefined || fields.location_id !== undefined) {
    revalidatePath(mapsPath(campaignId));
  }
}

export async function saveMapWalls(campaignId: string, mapId: string, walls: unknown) {
  const parsed = wallsSchema.parse(walls);
  const supabase = await createClient();
  // Gli array JS verrebbero convertiti in array Postgres: per jsonb serve la stringa.
  const { data, error } = await supabase
    .from("maps")
    .update({ walls: JSON.stringify(parsed) })
    .eq("id", mapId)
    .eq("campaign_id", campaignId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Mappa non trovata.");
  await afterMapChange(campaignId, mapId, "walls");
}

export async function deleteMap(campaignId: string, mapId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("maps").delete().eq("id", mapId).eq("campaign_id", campaignId);
  if (error) throw new Error(error.message);
  await publish({ campaignId, mapId, kind: "active" });
  revalidatePath(mapsPath(campaignId));
  redirect(withFlash(mapsPath(campaignId), "Mappa eliminata."));
}

async function assertMap(supabase: Awaited<ReturnType<typeof createClient>>, campaignId: string, mapId: string) {
  const { data } = await supabase
    .from("maps")
    .select("id")
    .eq("id", mapId)
    .eq("campaign_id", campaignId)
    .maybeSingle<Pick<GameMap, "id">>();
  if (!data) throw new Error("Mappa non trovata.");
}

export async function createMapToken(
  campaignId: string,
  mapId: string,
  input: TokenPatch,
): Promise<MapToken> {
  const fields = tokenSchema.parse(input);
  if (!fields.name) throw new Error("Il nome del token è obbligatorio.");
  const supabase = await createClient();
  await assertMap(supabase, campaignId, mapId);
  const { data, error } = await supabase
    .from("map_tokens")
    .insert({ ...fields, map_id: mapId, campaign_id: campaignId })
    .select("*")
    .single<MapToken>();
  if (error || !data) throw new Error(error?.message ?? "Creazione del token non riuscita.");
  await afterMapChange(campaignId, mapId, "tokens");
  return data;
}

export async function updateMapToken(
  campaignId: string,
  tokenId: string,
  patch: TokenPatch,
) {
  const parsed = tokenSchema.parse(patch);
  const fields = parsed.conditions ? { ...parsed, conditions: [...new Set(parsed.conditions)] } : parsed;
  const supabase = await createClient();
  // Posizione prima dello spostamento (per il movimento in combattimento).
  const moved = fields.x !== undefined || fields.y !== undefined;
  const { data: before } = moved
    ? await supabase
        .from("map_tokens")
        .select("x, y")
        .eq("id", tokenId)
        .eq("campaign_id", campaignId)
        .maybeSingle<Pick<MapToken, "x" | "y">>()
    : { data: null };
  const { data, error } = await supabase
    .from("map_tokens")
    .update(fields)
    .eq("id", tokenId)
    .eq("campaign_id", campaignId)
    .select("map_id")
    .returns<Pick<MapToken, "map_id">[]>();
  if (error) throw new Error(error.message);
  if (data?.[0]) await afterMapChange(campaignId, data[0].map_id, "tokens");
  if (data?.[0] && before) await noteDmMove(tokenId, before);
}

export async function deleteMapToken(campaignId: string, tokenId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("map_tokens")
    .delete()
    .eq("id", tokenId)
    .eq("campaign_id", campaignId)
    .select("map_id")
    .returns<Pick<MapToken, "map_id">[]>();
  if (error) throw new Error(error.message);
  if (data?.[0]) await afterMapChange(campaignId, data[0].map_id, "tokens");
}

/** Mette una mappa "in gioco": la mostrano proiettore e telefoni dei giocatori (null = nessuna). */
export async function setActiveMap(campaignId: string, mapId: string | null) {
  const supabase = await createClient();
  if (mapId) await assertMap(supabase, campaignId, mapId);
  const { data, error } = await supabase
    .from("campaigns")
    .update({ active_map_id: mapId })
    .eq("id", campaignId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Campagna non trovata.");
  await publish({ campaignId, mapId, kind: "active" });
  revalidatePath(mapsPath(campaignId));
}

/** Cancella le zone esplorate (resta visibile solo ciò che il gruppo vede ora). */
export async function resetMapFog(campaignId: string, mapId: string) {
  const supabase = await createClient();
  await assertMap(supabase, campaignId, mapId);
  await resetFog(mapId);
  await afterMapChange(campaignId, mapId, "fog");
}

// ---------------------------------------------------------------------------
// token con statistiche (mostri e NPC)
// ---------------------------------------------------------------------------

const StatTokensSchema = z.object({
  source: z.enum(["monster", "npc", "srd"]),
  /** id del mostro o dell'NPC, oppure chiave SRD. */
  id: z.string().min(1).max(80),
  count: z.number().int().min(1).max(20),
  hpMode: z.enum(["average", "roll"]),
  center: point,
  hidden: z.boolean(),
});

type Placed = { x: number; y: number; size: number };

/**
 * Posizioni a spirale attorno al centro, a passi di "size" caselle, evitando
 * le caselle già occupate da altri token (se la mappa è piena, si sovrappone).
 */
function spreadPositions(center: { x: number; y: number }, count: number, size: number, map: GameMap, occupied: Placed[]) {
  const g = map.grid_size;
  const step = Math.max(1, Math.round(size)) * g;
  const taken = [...occupied];
  const overlaps = (p: { x: number; y: number }) =>
    taken.some((t) => {
      const reach = ((Math.max(1, t.size) + Math.max(1, size)) / 2) * g - 1;
      return Math.abs(t.x - p.x) < reach && Math.abs(t.y - p.y) < reach;
    });
  const inside = (p: { x: number; y: number }) => p.x > 0 && p.y > 0 && p.x < map.width && p.y < map.height;
  const out: { x: number; y: number }[] = [];
  const MAX_RING = 40;
  for (let ring = 0; out.length < count && ring <= MAX_RING; ring++) {
    for (let dy = -ring; dy <= ring && out.length < count; dy++) {
      for (let dx = -ring; dx <= ring && out.length < count; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const p = snapTokenCenter({ x: center.x + dx * step, y: center.y + dy * step }, size, map);
        if (!inside(p) || overlaps(p)) continue;
        out.push(p);
        taken.push({ ...p, size });
      }
    }
  }
  while (out.length < count) out.push(snapTokenCenter(center, size, map));
  return out;
}

/**
 * Piazza uno o più token di un mostro (del bestiario o dalla SRD, che viene
 * importato) o di un NPC. Ogni token ha i propri PF: medi o tirati.
 */
export async function createStatTokens(
  campaignId: string,
  mapId: string,
  input: z.input<typeof StatTokensSchema>,
): Promise<MapToken[]> {
  const data = StatTokensSchema.parse(input);
  const supabase = await createClient();
  const { data: map } = await supabase
    .from("maps")
    .select("*")
    .eq("id", mapId)
    .eq("campaign_id", campaignId)
    .maybeSingle<GameMap>();
  if (!map) throw new Error("Mappa non trovata.");

  let name: string;
  let image: string | null;
  let sb: Statblock | null;
  let monsterId: string | null = null;
  let npcId: string | null = null;

  if (data.source === "npc") {
    uuid.parse(data.id);
    const npc = await npcStatblock(campaignId, data.id);
    if (!npc) throw new Error("NPC non trovato.");
    ({ name, image_url: image, statblock: sb } = npc);
    npcId = data.id;
  } else {
    let id = data.id;
    if (data.source === "srd") id = (await importSrdMonster(campaignId, data.id)).id;
    uuid.parse(id);
    const { data: m } = await supabase
      .from("monsters")
      .select("id, name, image_url, statblock")
      .eq("id", id)
      .eq("campaign_id", campaignId)
      .maybeSingle<Pick<Monster, "id" | "name" | "image_url" | "statblock">>();
    if (!m) throw new Error("Mostro non trovato.");
    name = m.name;
    image = m.image_url;
    sb = readStatblock(m.statblock);
    monsterId = m.id;
  }

  const c = sb ? computeStatblock(sb) : null;
  const size = c?.tokenSize ?? 1;

  // Numerazione: continua da quelli già sulla mappa ("Goblin 3", "Goblin 4"…).
  let first = 1;
  if (monsterId) {
    const { data: existing } = await supabase
      .from("map_tokens")
      .select("id")
      .eq("map_id", mapId)
      .eq("monster_id", monsterId)
      .returns<{ id: string }[]>();
    first = (existing?.length ?? 0) + 1;
  }
  const numbered = !!monsterId && (data.count > 1 || first > 1);

  const { data: placed } = await supabase
    .from("map_tokens")
    .select("x, y, size")
    .eq("map_id", mapId)
    .returns<Placed[]>();
  const rows = spreadPositions(data.center, data.count, size, map, placed ?? []).map((p, i) => {
    const hp = sb ? instanceHp(sb, data.hpMode) : null;
    return {
      map_id: mapId,
      campaign_id: campaignId,
      name: numbered ? `${name} ${first + i}` : name,
      monster_id: monsterId,
      npc_id: npcId,
      character_id: null,
      image_url: image,
      x: p.x,
      y: p.y,
      size,
      vision_enabled: true,
      vision_range: null,
      darkvision_range: c?.darkvisionCells ?? 0,
      hidden: data.hidden,
      hp_max: hp,
      hp_current: hp,
    };
  });

  const { data: created, error } = await supabase.from("map_tokens").insert(rows).select("*").returns<MapToken[]>();
  if (error || !created) throw new Error(error?.message ?? "Creazione dei token non riuscita.");
  await afterMapChange(campaignId, mapId, "tokens");
  return created;
}

async function assertToken(campaignId: string, tokenId: string) {
  uuid.parse(tokenId);
  const supabase = await createClient();
  const { data } = await supabase
    .from("map_tokens")
    .select("*")
    .eq("id", tokenId)
    .eq("campaign_id", campaignId)
    .maybeSingle<MapToken>();
  if (!data) throw new Error("Token non trovato.");
  return data;
}

const HpChangeSchema = z.union([
  z.object({ kind: z.enum(["damage", "heal", "temp"]), amount: z.number().int().min(0).max(9999) }),
  z.object({
    kind: z.literal("set"),
    current: z.number().int().min(0).max(9999).optional(),
    max: z.number().int().min(0).max(9999).optional(),
    temp: z.number().int().min(0).max(9999).optional(),
  }),
]);

/** Danni, cure, PF temporanei o valori impostati a mano su un'istanza. */
export async function changeTokenHp(campaignId: string, tokenId: string, change: TokenHpChange): Promise<MapToken> {
  const parsed = HpChangeSchema.parse(change);
  await assertToken(campaignId, tokenId);
  return mutateTokenHp(campaignId, tokenId, parsed);
}

/** Dà i PF a un token che non li ha (es. NPC a cui si è aggiunto un blocco dopo). */
export async function resetTokenHp(campaignId: string, tokenId: string, mode: "average" | "roll"): Promise<MapToken> {
  z.enum(["average", "roll"]).parse(mode);
  const token = await assertToken(campaignId, tokenId);
  const sb = await tokenStatblock(token);
  if (!sb) throw new Error("Questo token non ha un blocco statistiche.");
  const hp = instanceHp(sb, mode);
  return mutateTokenHp(campaignId, tokenId, { kind: "set", max: hp, current: hp, temp: 0 });
}

/** Blocco statistiche dietro un token (pannello dell'editor della mappa). */
export async function getTokenStats(
  campaignId: string,
  tokenId: string,
): Promise<{ statblock: Statblock; sourceName: string; href: string } | null> {
  const token = await assertToken(campaignId, tokenId);
  const sb = await tokenStatblock(token);
  if (!sb) return null;
  const supabase = await createClient();
  if (token.npc_id) {
    const { data } = await supabase.from("npcs").select("name").eq("id", token.npc_id).maybeSingle<{ name: string }>();
    return { statblock: sb, sourceName: data?.name ?? "NPC", href: `/campaigns/${campaignId}/npcs/${token.npc_id}` };
  }
  const { data } = await supabase
    .from("monsters")
    .select("name")
    .eq("id", token.monster_id)
    .maybeSingle<{ name: string }>();
  return { statblock: sb, sourceName: data?.name ?? "Mostro", href: `/campaigns/${campaignId}/bestiary/${token.monster_id}` };
}
