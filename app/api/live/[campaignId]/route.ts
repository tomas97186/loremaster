import { getCurrentUser } from "@/lib/db/auth";
import { getPool } from "@/lib/db/pool";
import { isCampaignOwner, playerCharacterIds } from "@/lib/live/access";
import { subscribe, type LiveEvent } from "@/lib/live/bus";
import { activeMapId, dmView, playerView, tableView } from "@/lib/live/state";
import { dmCombatState, publicCombatState } from "@/lib/combat/server";

async function withCombat<V extends object | null, C>(view: Promise<V>, combat: Promise<C>) {
  const [v, c] = await Promise.all([view, combat]);
  return v ? { ...v, combat: c } : null;
}

/**
 * Canale Server-Sent Events di una campagna.
 *   ?view=player       → stato visto dalle pedine dell'utente (mappa in gioco)
 *   ?view=table        → unione della visione del gruppo (solo DM, per il proiettore)
 *   ?view=dm&map=<id>  → aggiornamenti per l'editor del DM
 * Ogni stato include `combat`: il combattimento sulla mappa (vedi lib/combat/server.ts),
 * così ogni schermo usa una sola connessione.
 */
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autenticato.", { status: 401 });

  const { campaignId } = await params;
  const url = new URL(request.url);
  const view = url.searchParams.get("view");

  let characterIds: string[] = [];
  let dmMapId: string | null = null;

  if (view === "player") {
    characterIds = await playerCharacterIds(user.id, campaignId);
    if (characterIds.length === 0) return new Response("Non partecipi a questa campagna.", { status: 403 });
  } else if (view === "table" || view === "dm") {
    if (!(await isCampaignOwner(user.id, campaignId))) return new Response("Non consentito.", { status: 403 });
    if (view === "dm") {
      dmMapId = url.searchParams.get("map");
      const { rowCount } = await getPool().query("select 1 from maps where id = $1 and campaign_id = $2", [
        dmMapId,
        campaignId,
      ]);
      if (!rowCount) return new Response("Mappa non trovata.", { status: 404 });
    }
  } else {
    return new Response("Vista non valida.", { status: 400 });
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let mapId = view === "dm" ? dmMapId : await activeMapId(campaignId);
      let timer: ReturnType<typeof setTimeout> | null = null;
      let sending = false;
      let again = false;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const send = async () => {
        if (sending) {
          again = true;
          return;
        }
        sending = true;
        try {
          do {
            again = false;
            // Lo stato del combattimento viaggia sullo stesso canale: meno connessioni
            // aperte (i browser ne consentono 6 per host in HTTP/1.1).
            const payload =
              view === "player"
                ? await withCombat(playerView(mapId, characterIds), publicCombatState(mapId, characterIds))
                : view === "table"
                  ? await withCombat(tableView(mapId), publicCombatState(mapId, [], "table"))
                  : await withCombat(dmView(mapId!), dmCombatState(mapId!));
            write(`event: state\ndata: ${JSON.stringify(payload)}\n\n`);
          } while (again && !closed);
        } catch (err) {
          console.error("[live] errore nel calcolo dello stato", err);
        } finally {
          sending = false;
        }
      };

      // Più eventi ravvicinati (es. trascinamento) producono un solo invio.
      const schedule = () => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          void send();
        }, 60);
      };

      const onEvent = async (e: LiveEvent) => {
        if (e.kind === "players" && view === "player") {
          characterIds = await playerCharacterIds(user.id, campaignId);
          if (characterIds.length === 0) {
            write("event: revoked\ndata: {}\n\n");
            cleanup();
            return;
          }
        }
        if (e.kind === "active" && view !== "dm") {
          mapId = await activeMapId(campaignId);
          schedule();
          return;
        }
        if (e.mapId && e.mapId === mapId) schedule();
        else if (e.kind === "players") schedule();
        // PF di un personaggio cambiati dalla scheda: cambia lo stato del suo token.
        else if (e.kind === "sheet" && mapId) schedule();
      };

      const unsubscribe = await subscribe(campaignId, (e) => void onEvent(e));
      const ping = setInterval(() => write(": ping\n\n"), 20_000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(ping);
        if (timer) clearTimeout(timer);
        try {
          controller.close();
        } catch {
          // già chiuso
        }
      };
      request.signal.addEventListener("abort", () => cleanup());

      write("retry: 3000\n\n");
      await send();
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
