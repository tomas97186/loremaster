"use client";

import { CharacterSheet, useSheetStream } from "@/components/sheet/character-sheet";

/** Scheda del personaggio nella pagina del DM, aggiornata in tempo reale. */
export function DmSheet({ campaignId, characterId }: { campaignId: string; characterId: string }) {
  const { data, status } = useSheetStream(campaignId, characterId);
  if (!data?.character) {
    return (
      <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-text-muted">
        {status === "error" ? "Impossibile caricare la scheda." : "Caricamento della scheda…"}
      </p>
    );
  }
  return <CharacterSheet campaignId={campaignId} state={data} variant="desktop" />;
}
