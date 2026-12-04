import { notFound } from "next/navigation";
import { createClient } from "@/lib/db/client";
import type { Campaign, CampaignPlayer, Character, GameMap, Location, MapToken, Monster, Npc } from "@/lib/db/types";
import { srdIndex } from "@/lib/monsters/srd";
import { MapEditor } from "./map-editor";
import { DEFAULT_SCALE } from "@/lib/maps/scale";
import { getPool } from "@/lib/db/pool";
import type { EncounterOption } from "./combat-panel";

/** Incontri non completati con i mostri previsti (per "piazza l'incontro"). */
async function loadEncounters(campaignId: string): Promise<EncounterOption[]> {
  const { rows } = await getPool().query<EncounterOption & { monsters: EncounterOption["monsters"] | null }>(
    `select e.id, coalesce(nullif(e.name, ''), 'Incontro') as name,
            coalesce(s.title, q.title) as context, e.xp,
            (select json_agg(json_build_object('monster_id', em.monster_id, 'name', m.name, 'quantity', em.quantity) order by m.name)
               from encounter_monsters em join monsters m on m.id = em.monster_id
              where em.encounter_id = e.id) as monsters
       from encounters e
       left join sessions s on s.id = e.session_id
       left join quests q on q.id = e.quest_id
      where e.campaign_id = $1 and not e.completed
      order by s.session_number desc nulls last, e.position, e.created_at`,
    [campaignId],
  );
  return rows.map((r) => ({ ...r, monsters: r.monsters ?? [] }));
}

export default async function MapPage({
  params,
}: {
  params: Promise<{ campaignId: string; mapId: string }>;
}) {
  const { campaignId, mapId } = await params;
  const supabase = await createClient();

  const [
    { data: map },
    { data: tokens },
    { data: characters },
    { data: npcs },
    { data: locations },
    { data: campaign },
    { data: players },
    { data: monsters },
    srd,
  ] = await Promise.all([
      supabase
        .from("maps")
        .select("*")
        .eq("id", mapId)
        .eq("campaign_id", campaignId)
        .maybeSingle<GameMap>(),
      supabase
        .from("map_tokens")
        .select("*")
        .eq("map_id", mapId)
        .order("created_at")
        .returns<MapToken[]>(),
      supabase
        .from("characters")
        .select("id, name, image_url")
        .eq("campaign_id", campaignId)
        .order("name")
        .returns<Pick<Character, "id" | "name" | "image_url">[]>(),
      supabase
        .from("npcs")
        .select("id, name, image_url, statblock, monster_id")
        .eq("campaign_id", campaignId)
        .order("name")
        .returns<Pick<Npc, "id" | "name" | "image_url" | "statblock" | "monster_id">[]>(),
      supabase
        .from("locations")
        .select("id, name")
        .eq("campaign_id", campaignId)
        .order("name")
        .returns<Pick<Location, "id" | "name">[]>(),
      supabase
        .from("campaigns")
        .select("active_map_id, grid_distance, grid_units")
        .eq("id", campaignId)
        .maybeSingle<Pick<Campaign, "active_map_id" | "grid_distance" | "grid_units">>(),
      supabase
        .from("campaign_players")
        .select("character_id")
        .eq("campaign_id", campaignId)
        .returns<Pick<CampaignPlayer, "character_id">[]>(),
      supabase
        .from("monsters")
        .select("id, name, cr, srd_key")
        .eq("campaign_id", campaignId)
        .order("name")
        .returns<Pick<Monster, "id" | "name" | "cr" | "srd_key">[]>(),
      srdIndex(),
    ]);

  if (!map) notFound();
  const encounters = await loadEncounters(campaignId);

  return (
    <MapEditor
      campaignId={campaignId}
      initialMap={map}
      initialTokens={tokens ?? []}
      characters={characters ?? []}
      npcs={(npcs ?? []).map((n) => ({
        id: n.id,
        name: n.name,
        image_url: n.image_url,
        hasStats: n.statblock != null || n.monster_id != null,
      }))}
      monsters={(monsters ?? []).map((m) => ({ id: m.id, name: m.name, cr: Number(m.cr), srdKey: m.srd_key }))}
      srd={srd.map((m) => ({ key: m.key, name: m.name, cr: m.crValue }))}
      locations={locations ?? []}
      initiallyActive={campaign?.active_map_id === mapId}
      campaignScale={
        campaign ? { distance: campaign.grid_distance, units: campaign.grid_units } : DEFAULT_SCALE
      }
      playerCharacterIds={(players ?? []).map((p) => p.character_id)}
      encounters={encounters}
    />
  );
}
