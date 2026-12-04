"use client";

import { useCallback, useState, type ReactNode } from "react";
import { RollDialogView, RollResultCard, type RollRequest } from "@/components/sheet/roll-dialog";
import type { RollEntry } from "@/lib/sheets/types";

/**
 * Tiri del DM per mostri e NPC: dialog (vantaggio, "ho tirato __", segreto) e
 * risultato grande. I tiri partono segreti: il DM può renderli pubblici.
 */
export function useDmRoller(campaignId: string): { onRoll: (req: RollRequest) => void; element: ReactNode } {
  const [request, setRequest] = useState<RollRequest | null>(null);
  const [result, setResult] = useState<RollEntry | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onRoll = useCallback((req: RollRequest) => {
    setError(null);
    setRequest(req);
  }, []);

  const element = (
    <>
      {request ? (
        <RollDialogView
          campaignId={campaignId}
          characterId={null}
          isDm
          defaultSecret
          notify={(m) => setError(m)}
          request={request}
          onClose={() => setRequest(null)}
          onRolled={(entry) => {
            setRequest(null);
            setResult(entry);
          }}
        />
      ) : null}
      {result ? <RollResultCard entry={result} onClose={() => setResult(null)} /> : null}
      {error ? (
        <div
          role="alert"
          className="fixed bottom-4 left-1/2 z-[80] -translate-x-1/2 rounded-xl bg-danger px-4 py-2 text-sm text-white shadow-pop"
          onClick={() => setError(null)}
        >
          {error}
        </div>
      ) : null}
    </>
  );

  return { onRoll, element };
}
