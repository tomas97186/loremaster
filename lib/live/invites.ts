// Inviti dei giocatori: un codice per personaggio, generato dal DM e mostrato come QR.

import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { headers } from "next/headers";
import { getPool } from "@/lib/db/pool";
import { publish } from "./bus";

export function newInviteCode() {
  return randomBytes(12).toString("base64url");
}

export interface InviteInfo {
  character_id: string;
  character_name: string;
  character_image: string | null;
  campaign_id: string;
  campaign_name: string;
  claimed_by: string | null;
}

export async function findInvite(code: string): Promise<InviteInfo | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(code)) return null;
  const { rows } = await getPool().query<InviteInfo>(
    `select ch.id as character_id, ch.name as character_name, ch.image_url as character_image,
            c.id as campaign_id, c.name as campaign_name, p.user_id as claimed_by
       from characters ch
       join campaigns c on c.id = ch.campaign_id
       left join campaign_players p on p.character_id = ch.id
      where ch.invite_code = $1`,
    [code],
  );
  return rows[0] ?? null;
}

/** Collega l'utente al personaggio dell'invito. Il codice viene consumato. */
export async function claimInvite(userId: string, code: string): Promise<{ error: string } | { campaignId: string }> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string; campaign_id: string }>(
      "select id, campaign_id from characters where invite_code = $1 for update",
      [code],
    );
    const character = rows[0];
    if (!character) {
      await client.query("rollback");
      return { error: "Invito non valido o già usato. Chiedi al DM un nuovo link." };
    }
    const { rows: existing } = await client.query<{ user_id: string }>(
      "select user_id from campaign_players where character_id = $1",
      [character.id],
    );
    if (existing[0] && existing[0].user_id !== userId) {
      await client.query("rollback");
      return { error: "Questo personaggio è già collegato a un altro giocatore." };
    }
    if (!existing[0]) {
      await client.query(
        "insert into campaign_players (campaign_id, user_id, character_id) values ($1, $2, $3)",
        [character.campaign_id, userId, character.id],
      );
    }
    await client.query("update characters set invite_code = null where id = $1", [character.id]);
    await client.query("commit");
    await publish({ campaignId: character.campaign_id, kind: "players" });
    return { campaignId: character.campaign_id };
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function lanAddress() {
  const candidates: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === "IPv4" && !net.internal) candidates.push(net.address);
    }
  }
  return (
    candidates.find((a) => a.startsWith("192.168.")) ??
    candidates.find((a) => a.startsWith("10.")) ??
    candidates.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a)) ??
    null
  );
}

/**
 * Indirizzo con cui i telefoni raggiungono l'app. Priorità: APP_PUBLIC_URL,
 * poi l'host della richiesta; se è "localhost" si prova con l'IP di rete locale.
 */
export async function publicBaseUrl() {
  const env = process.env.APP_PUBLIC_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  const [hostname, port] = host.split(":");
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
    const ip = lanAddress();
    if (ip) return `${proto}://${ip}${port ? `:${port}` : ""}`;
  }
  return `${proto}://${host}`;
}
