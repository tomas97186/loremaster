"use client";

import { useEffect, useState } from "react";
import type { SheetLiveState } from "@/lib/sheets/types";
import { useLiveStream } from "@/lib/live/use-live";
import { cn } from "@/lib/utils";

/** Quanto resta visibile un tiro sul proiettore. */
const VISIBLE_MS = 20_000;

/** Ultimi tiri pubblici, in basso a sinistra; svaniscono da soli. */
export function TableRolls({ campaignId }: { campaignId: string }) {
  const { data } = useLiveStream<SheetLiveState>(`/api/live/${campaignId}/sheet?view=table`);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const recent = (data?.rolls ?? []).filter((r) => now - new Date(r.created_at).getTime() < VISIBLE_MS).slice(0, 4);
  if (recent.length === 0) return null;

  return (
    <div className="pointer-events-none absolute bottom-6 left-6 flex w-80 flex-col-reverse gap-2">
      {recent.map((r, i) => (
        <div
          key={r.id}
          className={cn(
            "flex animate-fade-up items-center gap-4 rounded-2xl bg-black/75 px-4 py-3 ring-1 backdrop-blur",
            r.detail.critical === "success" ? "ring-amber-400/70" : r.detail.critical === "fail" ? "ring-red-500/60" : "ring-white/10",
            i > 0 && "opacity-70",
          )}
        >
          <span
            className={cn(
              "w-14 shrink-0 text-center font-display text-4xl font-bold tabular-nums",
              r.detail.critical === "success" ? "text-amber-300" : r.detail.critical === "fail" ? "text-red-400" : "text-white",
            )}
          >
            {r.total}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold text-white">{r.character_name ?? r.user_name ?? "DM"}</span>
            <span className="block truncate text-sm text-white/60">{r.reason ?? r.formula}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
