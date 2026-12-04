import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/db/auth";
import { getPool } from "@/lib/db/pool";
import { playerCampaigns } from "@/lib/live/access";
import { PlayerView, type PlayerCharacter } from "./player-view";

export default async function PlayCampaignPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const all = await playerCampaigns(user.id);
  const mine = all.filter((r) => r.campaign_id === campaignId);
  if (mine.length === 0) notFound();

  const { rows: characters } = await getPool().query<PlayerCharacter>(
    `select id, name, image_url, race, class, level, player_name
       from characters where id = any($1) order by name`,
    [mine.map((r) => r.character_id)],
  );

  return (
    <PlayerView
      campaignId={campaignId}
      campaignName={mine[0].campaign_name}
      characters={characters}
      username={user.email}
      hasOtherCampaigns={new Set(all.map((r) => r.campaign_id)).size > 1}
    />
  );
}
