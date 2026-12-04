"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { getPool } from "@/lib/db/pool";
import type { GameMap, MapToken, MapWall } from "@/lib/db/types";
import { playerCharacterIds } from "@/lib/live/access";
import { activeMapId, afterMapChange } from "@/lib/live/state";
import { distanceToSegment, movementBlocked, snapTokenCenter } from "@/lib/maps/geometry";
import { publish } from "@/lib/live/bus";
import { chargeMovement } from "@/lib/combat/server";
import { moveCostCells } from "@/lib/combat/rules";

export type PlayResult = { ok: true } | { ok: false; error: string };

const uuid = z.uuid();

async function playerContext(campaignId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error("Non autenticato.");
  const characterIds = await playerCharacterIds(user.id, campaignId);
  if (characterIds.length === 0) throw new Error("Non partecipi a questa campagna.");
  const mapId = await activeMapId(campaignId);
  return { characterIds: new Set(characterIds), mapId };
}

/** Sposta una pedina del giocatore. Il server aggancia alla griglia e blocca i muri. */
export async function movePlayerToken(
  campaignId: string,
  tokenId: string,
  target: { x: number; y: number },
): Promise<PlayResult> {
  uuid.parse(campaignId);
  uuid.parse(tokenId);
  const point = z.object({ x: z.number().finite(), y: z.number().finite() }).parse(target);
  const { characterIds, mapId } = await playerContext(campaignId);
  if (!mapId) return { ok: false, error: "Nessuna mappa in gioco." };

  const pool = getPool();
  const [{ rows: maps }, { rows: tokens }] = await Promise.all([
    pool.query<GameMap>("select * from maps where id = $1", [mapId]),
    pool.query<MapToken>("select * from map_tokens where id = $1 and map_id = $2", [tokenId, mapId]),
  ]);
  const map = maps[0];
  const token = tokens[0];
  if (!map || !token) return { ok: false, error: "Pedina non trovata sulla mappa in gioco." };
  if (!token.character_id || !characterIds.has(token.character_id)) {
    return { ok: false, error: "Puoi muovere solo la tua pedina." };
  }
  if (map.movement_locked) return { ok: false, error: "Il DM ha bloccato i movimenti." };

  const to = snapTokenCenter(point, token.size, map);
  if (to.x < 0 || to.y < 0 || to.x > map.width || to.y > map.height) {
    return { ok: false, error: "Non puoi uscire dalla mappa." };
  }
  if (to.x === token.x && to.y === token.y) return { ok: true };
  if (movementBlocked({ x: token.x, y: token.y }, to, (map.walls ?? []) as MapWall[])) {
    return { ok: false, error: "Qualcosa blocca il passaggio." };
  }

  // In combattimento: solo nel proprio turno ed entro il movimento rimasto.
  const cost = moveCostCells(token, to, map.grid_size);
  const client = await pool.connect();
  let combatId: string | null = null;
  try {
    await client.query("begin");
    const charge = await chargeMovement(client, { mapId, tokenId, cost, by: "player" });
    if (!charge.ok) {
      await client.query("rollback");
      return { ok: false, error: charge.error };
    }
    combatId = charge.combatId;
    // La pedina deve essere ancora dove l'abbiamo letta (niente mosse sovrapposte).
    const { rowCount } = await client.query(
      "update map_tokens set x = $1, y = $2 where id = $3 and x = $4 and y = $5",
      [to.x, to.y, tokenId, token.x, token.y],
    );
    if (!rowCount) {
      await client.query("rollback");
      return { ok: false, error: "La pedina si è appena mossa: riprova." };
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await afterMapChange(campaignId, mapId, "tokens");
  if (combatId) await publish({ campaignId, mapId, kind: "combat" });
  return { ok: true };
}

/** Apre o chiude una porta vicina a una delle pedine del giocatore. */
export async function togglePlayerDoor(campaignId: string, wallId: string): Promise<PlayResult> {
  uuid.parse(campaignId);
  z.string().min(1).max(64).parse(wallId);
  const { characterIds, mapId } = await playerContext(campaignId);
  if (!mapId) return { ok: false, error: "Nessuna mappa in gioco." };

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows: maps } = await client.query<GameMap>("select * from maps where id = $1 for update", [mapId]);
    const map = maps[0];
    if (!map) throw new Error("Mappa non trovata.");
    const walls = (map.walls ?? []) as MapWall[];
    const door = walls.find((w) => w.id === wallId);
    // Le porte segrete per i giocatori non esistono: il DM le trasforma in porte quando vengono scoperte.
    if (!door || door.kind !== "door") {
      await client.query("rollback");
      return { ok: false, error: "Porta non trovata." };
    }
    if (door.doorState === "locked") {
      await client.query("rollback");
      return { ok: false, error: "La porta è chiusa a chiave." };
    }
    const { rows: tokens } = await client.query<MapToken>(
      "select * from map_tokens where map_id = $1 and character_id = any($2)",
      [mapId, [...characterIds]],
    );
    const reach = map.grid_size * 1.25;
    const near = tokens.some((t) => distanceToSegment(t, door) <= reach + (t.size - 1) * map.grid_size * 0.5);
    if (!near) {
      await client.query("rollback");
      return { ok: false, error: "Sei troppo lontano dalla porta." };
    }
    const next = walls.map((w) =>
      w.id === wallId ? { ...w, doorState: w.doorState === "open" ? "closed" : "open" } : w,
    );
    await client.query("update maps set walls = $1 where id = $2", [JSON.stringify(next), mapId]);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  await afterMapChange(campaignId, mapId, "walls");
  return { ok: true };
}
