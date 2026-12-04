import { notFound } from "next/navigation";
import { createClient } from "@/lib/db/client";
import type { Campaign, Monster, Npc } from "@/lib/db/types";
import { readStatblock } from "@/lib/rules/dnd5e/statblock";
import { DEFAULT_SCALE, asUnit } from "@/lib/maps/scale";
import { MonsterWorkspace } from "./monster-workspace";

export default async function MonsterPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignId: string; monsterId: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { campaignId, monsterId } = await params;
  const { edit } = await searchParams;
  const supabase = await createClient();
  const [{ data: monster }, { data: campaign }, { data: npcs }] = await Promise.all([
    supabase.from("monsters").select("*").eq("id", monsterId).eq("campaign_id", campaignId).maybeSingle<Monster>(),
    supabase
      .from("campaigns")
      .select("grid_distance, grid_units")
      .eq("id", campaignId)
      .maybeSingle<Pick<Campaign, "grid_distance" | "grid_units">>(),
    supabase
      .from("npcs")
      .select("id, name")
      .eq("campaign_id", campaignId)
      .eq("monster_id", monsterId)
      .order("name")
      .returns<Pick<Npc, "id" | "name">[]>(),
  ]);
  if (!monster) notFound();

  return (
    <MonsterWorkspace
      campaignId={campaignId}
      monster={{
        id: monster.id,
        name: monster.name,
        source: monster.source,
        image_url: monster.image_url,
        statblock: readStatblock(monster.statblock),
      }}
      npcs={npcs ?? []}
      initiallyEditing={edit === "1"}
      scale={campaign ? { distance: campaign.grid_distance, units: asUnit(campaign.grid_units) } : DEFAULT_SCALE}
    />
  );
}
