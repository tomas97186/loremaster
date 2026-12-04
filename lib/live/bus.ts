import { EventEmitter } from "node:events";
import type { PoolClient } from "pg";
import { getPool } from "@/lib/db/pool";

/**
 * Bus degli eventi "live" (mappa in gioco, spostamenti, porte...).
 * Pubblica con pg_notify e ascolta con LISTEN su una connessione dedicata:
 * funziona anche se server action e route handler vivono in moduli/processi diversi.
 */

const CHANNEL = "lm_live";

export interface LiveEvent {
  campaignId: string;
  mapId?: string | null;
  kind: "map" | "tokens" | "walls" | "settings" | "fog" | "active" | "players" | "sheet" | "roll" | "combat";
  /** Per "sheet" e "roll": il personaggio interessato. */
  characterId?: string | null;
}

interface BusState {
  emitter: EventEmitter;
  client: PoolClient | null;
  connecting: Promise<void> | null;
}

const g = globalThis as unknown as { __lmLiveBus?: BusState };

function state(): BusState {
  if (!g.__lmLiveBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    g.__lmLiveBus = { emitter, client: null, connecting: null };
  }
  return g.__lmLiveBus;
}

async function ensureListening() {
  const s = state();
  if (s.client) return;
  s.connecting ??= (async () => {
    const client = await getPool().connect();
    client.on("notification", (msg) => {
      if (msg.channel !== CHANNEL || !msg.payload) return;
      try {
        const event = JSON.parse(msg.payload) as LiveEvent;
        s.emitter.emit(event.campaignId, event);
      } catch {
        // payload malformato: ignorato
      }
    });
    const reset = () => {
      s.client = null;
      s.connecting = null;
    };
    client.on("error", reset);
    client.on("end", reset);
    await client.query(`listen ${CHANNEL}`);
    s.client = client;
  })().finally(() => {
    s.connecting = null;
  });
  await s.connecting;
}

export async function publish(event: LiveEvent) {
  await getPool().query("select pg_notify($1, $2)", [CHANNEL, JSON.stringify(event)]);
}

/** Si iscrive agli eventi di una campagna. Restituisce la funzione per disiscriversi. */
export async function subscribe(campaignId: string, listener: (e: LiveEvent) => void) {
  await ensureListening();
  const { emitter } = state();
  emitter.on(campaignId, listener);
  return () => {
    emitter.off(campaignId, listener);
  };
}
