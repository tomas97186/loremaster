// Mostri e istanze sulla mappa, lato server.
//
// Nota: queste funzioni non controllano i permessi. Chi le chiama deve aver
// già verificato che l'utente sia il DM della campagna.

import { getPool } from "@/lib/db/pool";
import type { MapToken, Monster } from "@/lib/db/types";
import { roll } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import { applyDamage, applyHealing, applyTempHp } from "@/lib/rules/dnd5e/hp";
import { computeStatblock, readStatblock, type Statblock } from "@/lib/rules/dnd5e/statblock";
import { afterMapChange } from "@/lib/live/state";
import { publish } from "@/lib/live/bus";

/** Colonne del bestiario copiate dal blocco (per filtri e ordinamento). */
export function monsterColumns(sb: Statblock) {
  const c = computeStatblock(sb);
  return { cr: c.crValue, xp: c.xp, creature_type: sb.type || null, size: sb.size };
}

export async function loadMonster(campaignId: string, monsterId: string) {
  const { rows } = await getPool().query<Monster>("select * from monsters where id = $1 and campaign_id = $2", [
    monsterId,
    campaignId,
  ]);
  return rows[0] ?? null;
}

/** Blocco statistiche effettivo di un NPC: il suo, altrimenti quello del modello. */
export async function npcStatblock(campaignId: string, npcId: string) {
  const { rows } = await getPool().query<{ statblock: unknown; model: unknown; name: string; image_url: string | null }>(
    `select n.statblock, m.statblock as model, n.name, n.image_url
       from npcs n left join monsters m on m.id = n.monster_id
      where n.id = $1 and n.campaign_id = $2`,
    [npcId, campaignId],
  );
  const r = rows[0];
  if (!r) return null;
  const raw = r.statblock ?? r.model;
  return { name: r.name, image_url: r.image_url, statblock: raw ? readStatblock(raw) : null };
}

/** Statistiche dietro un token (mostro o NPC); null = token senza blocco. */
export async function tokenStatblock(token: Pick<MapToken, "campaign_id" | "monster_id" | "npc_id">) {
  if (token.npc_id) return (await npcStatblock(token.campaign_id, token.npc_id))?.statblock ?? null;
  if (token.monster_id) {
    const m = await loadMonster(token.campaign_id, token.monster_id);
    return m ? readStatblock(m.statblock) : null;
  }
  return null;
}

/** PF di una nuova istanza: valore medio o tirati con la formula dei dadi vita. */
export function instanceHp(sb: Statblock, mode: "average" | "roll"): number {
  if (mode === "roll" && sb.hp.formula) {
    try {
      return Math.max(1, roll(sb.hp.formula, cryptoRng).total);
    } catch {
      // formula non valida: si usa la media
    }
  }
  return Math.max(1, sb.hp.average);
}

export type TokenHpChange = { kind: "damage" | "heal" | "temp"; amount: number } | { kind: "set"; current?: number; max?: number; temp?: number };

/**
 * Modifica atomica dei PF di un'istanza (stessa logica della scheda: prima i
 * PF temporanei; i mostri a 0 PF sono "a terra", senza tiri contro la morte).
 */
export async function mutateTokenHp(campaignId: string, tokenId: string, change: TokenHpChange) {
  const client = await getPool().connect();
  let token: MapToken;
  let combatChanged = false;
  try {
    await client.query("begin");
    const { rows } = await client.query<MapToken>(
      "select * from map_tokens where id = $1 and campaign_id = $2 for update",
      [tokenId, campaignId],
    );
    const cur = rows[0];
    if (!cur) throw new Error("Token non trovato.");
    if (cur.hp_max == null && change.kind !== "set") throw new Error("Questo token non ha punti ferita.");

    const before = {
      current: cur.hp_current ?? cur.hp_max ?? 0,
      max: cur.hp_max ?? 0,
      temp: cur.hp_temp,
      deathSaves: { successes: 0, failures: 0 },
    };
    let after = before;
    if (change.kind !== "set") {
      if (change.kind === "damage") after = applyDamage(before, change.amount).state;
      else if (change.kind === "heal") after = applyHealing(before, change.amount).state;
      else after = applyTempHp(before, change.amount);
    } else {
      const max = change.max ?? before.max;
      after = {
        ...before,
        max,
        current: Math.min(max, change.current ?? (change.max != null && before.current === before.max ? max : before.current)),
        temp: change.temp ?? before.temp,
      };
    }

    const res = await client.query<MapToken>(
      `update map_tokens set hp_current = $2, hp_max = $3, hp_temp = $4 where id = $1 returning *`,
      [tokenId, Math.max(0, after.current), Math.max(0, after.max), Math.max(0, after.temp)],
    );
    token = res.rows[0];
    // In combattimento: un mostro che scende a 0 PF è sconfitto; se torna sopra 0, non più.
    const dropped = before.current > 0 && after.current <= 0;
    const revived = before.current <= 0 && after.current > 0;
    if (dropped || revived) {
      const upd = await client.query(
        `update combatants c set defeated = $2
           from combats k
          where k.id = c.combat_id and k.status <> 'ended' and c.token_id = $1 and c.character_id is null`,
        [tokenId, dropped],
      );
      combatChanged = (upd.rowCount ?? 0) > 0;
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  await afterMapChange(campaignId, token.map_id, "tokens");
  if (combatChanged) await publish({ campaignId, mapId: token.map_id, kind: "combat" });
  return token;
}
