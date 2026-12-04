import QRCode from "qrcode";
import { Smartphone } from "lucide-react";
import { createClient } from "@/lib/db/client";
import { getPool } from "@/lib/db/pool";
import type { CampaignPlayer, Character } from "@/lib/db/types";
import { publicBaseUrl } from "@/lib/live/invites";
import { Card } from "@/components/ui/card";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmModalButton } from "@/components/ui/confirm-modal-button";
import { buttonClass } from "@/components/ui/button";
import { CopyLinkButton } from "./copy-link-button";
import {
  createCharacterInvite,
  revokeCharacterInvite,
  unlinkCharacterPlayer,
} from "../actions";

/** Scheda "Giocatore": collegamento di un account al personaggio tramite invito (QR). */
export async function PlayerAccess({
  campaignId,
  character,
}: {
  campaignId: string;
  character: Pick<Character, "id" | "name" | "invite_code">;
}) {
  const supabase = await createClient();
  const { data: link } = await supabase
    .from("campaign_players")
    .select("*")
    .eq("character_id", character.id)
    .maybeSingle<CampaignPlayer>();

  let playerName: string | null = null;
  if (link) {
    const { rows } = await getPool().query<{ name: string }>(
      "select coalesce(username, email) as name from users where id = $1",
      [link.user_id],
    );
    playerName = rows[0]?.name ?? "?";
  }

  const inviteUrl = character.invite_code ? `${await publicBaseUrl()}/join/${character.invite_code}` : null;
  const qrSvg = inviteUrl
    ? await QRCode.toString(inviteUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
    : null;

  return (
    <Card className="mt-6">
      <div className="mb-4 flex items-center gap-2">
        <Smartphone size={18} className="text-accent" />
        <h2 className="font-display text-lg font-semibold text-text">Giocatore</h2>
      </div>

      {link ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text">
            Giocato da <strong>{playerName}</strong>. Dal telefono vede e muove solo la pedina di {character.name}.
          </p>
          <form action={unlinkCharacterPlayer.bind(null, campaignId, character.id)}>
            <ConfirmModalButton
              confirmTitle="Scollega giocatore"
              confirmMessage={`${playerName} non potrà più controllare ${character.name}. L'account resta, potrai invitarlo di nuovo.`}
              className={buttonClass({ variant: "secondary", size: "sm" })}
            >
              Scollega
            </ConfirmModalButton>
          </form>
        </div>
      ) : inviteUrl && qrSvg ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div
            className="size-44 shrink-0 rounded-xl bg-white p-2 [&_svg]:size-full"
            // SVG generato dal server a partire dal nostro URL.
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <div className="min-w-0 space-y-3">
            <p className="text-sm text-text-muted">
              Il giocatore inquadra il codice con il telefono (deve essere sulla stessa rete Wi-Fi), crea un
              account con nome utente e password ed entra come <strong className="text-text">{character.name}</strong>.
              L&apos;invito vale una sola volta.
            </p>
            <p className="break-all rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs text-text">{inviteUrl}</p>
            <div className="flex flex-wrap gap-2">
              <CopyLinkButton url={inviteUrl} />
              <form action={createCharacterInvite.bind(null, campaignId, character.id)}>
                <SubmitButton variant="secondary" size="sm">
                  Rigenera
                </SubmitButton>
              </form>
              <form action={revokeCharacterInvite.bind(null, campaignId, character.id)}>
                <SubmitButton variant="ghost" size="sm">
                  Annulla invito
                </SubmitButton>
              </form>
            </div>
            <p className="text-xs text-text-muted">
              L&apos;indirizzo non è raggiungibile dai telefoni? Imposta <code>APP_PUBLIC_URL</code> (es.
              http://192.168.1.20:3000) nel file .env.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">
            Nessun giocatore collegato. Genera un invito per far controllare {character.name} da un telefono.
          </p>
          <form action={createCharacterInvite.bind(null, campaignId, character.id)}>
            <SubmitButton size="sm">Genera invito</SubmitButton>
          </form>
        </div>
      )}
    </Card>
  );
}
