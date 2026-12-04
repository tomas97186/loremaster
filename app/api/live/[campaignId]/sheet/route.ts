import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { characterAccess, isCampaignOwner } from "@/lib/live/access";
import { liveStream } from "@/lib/live/sse";
import { sheetLiveState } from "@/lib/sheets/server";

/**
 * Canale SSE delle schede di una campagna.
 *   ?character=<id> → scheda completa (DM della campagna o giocatore di quel personaggio)
 *   ?view=table     → PF del gruppo e tiri pubblici (solo DM, per il proiettore)
 * Chiunque altro riceve 403: la scheda di un altro giocatore non esce mai dal server.
 */
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autenticato.", { status: 401 });

  const { campaignId } = await params;
  if (!z.uuid().safeParse(campaignId).success) return new Response("Campagna non valida.", { status: 400 });
  const url = new URL(request.url);

  if (url.searchParams.get("view") === "table") {
    if (!(await isCampaignOwner(user.id, campaignId))) return new Response("Non consentito.", { status: 403 });
    return liveStream(
      request,
      campaignId,
      () => sheetLiveState(campaignId, "table", null),
      (e) => (e.kind === "sheet" || e.kind === "roll" ? "send" : "ignore"),
    );
  }

  const characterId = url.searchParams.get("character");
  if (!characterId || !z.uuid().safeParse(characterId).success) {
    return new Response("Personaggio non valido.", { status: 400 });
  }
  const acc = await characterAccess(user.id, characterId);
  if (!acc || acc.campaignId !== campaignId) return new Response("Non consentito.", { status: 403 });
  let role = acc.role;

  return liveStream(
    request,
    campaignId,
    () => sheetLiveState(campaignId, role, characterId),
    async (e) => {
      if (e.kind === "players") {
        const again = await characterAccess(user.id, characterId);
        if (!again) return "revoke";
        role = again.role;
        return "send";
      }
      return e.kind === "sheet" || e.kind === "roll" ? "send" : "ignore";
    },
  );
}
