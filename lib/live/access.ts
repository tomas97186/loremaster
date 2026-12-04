// Permessi per la modalità live. I giocatori non sono proprietari della
// campagna, quindi qui non si usa il QueryBuilder (che filtra per owner_id).

import { getPool } from "@/lib/db/pool";

export async function isCampaignOwner(userId: string, campaignId: string) {
  const { rowCount } = await getPool().query(
    "select 1 from campaigns where id = $1 and owner_id = $2",
    [campaignId, userId],
  );
  return (rowCount ?? 0) > 0;
}

/** Personaggi che l'utente gioca nella campagna (vuoto = non è un giocatore). */
export async function playerCharacterIds(userId: string, campaignId: string) {
  const { rows } = await getPool().query<{ character_id: string }>(
    "select character_id from campaign_players where user_id = $1 and campaign_id = $2",
    [userId, campaignId],
  );
  return rows.map((r) => r.character_id);
}

export type CharacterRole = "dm" | "player";

/**
 * Chi può leggere e modificare la scheda completa di un personaggio: il DM
 * proprietario della campagna e il giocatore collegato. Null = nessun accesso.
 */
export async function characterAccess(userId: string, characterId: string) {
  const { rows } = await getPool().query<{ campaign_id: string; is_owner: boolean; is_player: boolean }>(
    `select ch.campaign_id,
            c.owner_id = $2 as is_owner,
            exists (select 1 from campaign_players p where p.character_id = ch.id and p.user_id = $2) as is_player
       from characters ch
       join campaigns c on c.id = ch.campaign_id
      where ch.id = $1`,
    [characterId, userId],
  );
  const r = rows[0];
  if (!r || (!r.is_owner && !r.is_player)) return null;
  return { campaignId: r.campaign_id, role: (r.is_owner ? "dm" : "player") as CharacterRole };
}

export interface PlayerCampaign {
  campaign_id: string;
  campaign_name: string;
  character_id: string;
  character_name: string;
  character_image: string | null;
}

/** Tutte le partite in cui l'utente gioca. */
export async function playerCampaigns(userId: string) {
  const { rows } = await getPool().query<PlayerCampaign>(
    `select c.id as campaign_id, c.name as campaign_name,
            ch.id as character_id, ch.name as character_name, ch.image_url as character_image
       from campaign_players p
       join campaigns c on c.id = p.campaign_id
       join characters ch on ch.id = p.character_id
      where p.user_id = $1
      order by c.name, ch.name`,
    [userId],
  );
  return rows;
}

export async function ownsAnyCampaign(userId: string) {
  const { rowCount } = await getPool().query("select 1 from campaigns where owner_id = $1 limit 1", [userId]);
  return (rowCount ?? 0) > 0;
}
