"use client";

import { useEffect, useRef, useState } from "react";
import { Expand, Maximize, Minimize } from "lucide-react";
import type { PlayerLiveState } from "@/lib/live/state";
import { useLiveStream } from "@/lib/live/use-live";
import { LiveCanvas, type LiveCanvasHandle } from "@/components/maps/live-canvas";
import { cn } from "@/lib/utils";
import { TableRolls } from "./table-rolls";
import { InitiativeBar } from "@/components/combat/initiative-bar";
import type { PublicCombatState } from "@/lib/combat/types";

/**
 * Schermo del proiettore: mappa a tutto schermo con l'unione di ciò che vede il
 * gruppo e le zone già esplorate. I controlli compaiono solo muovendo il mouse.
 */
export function TableView({ campaignId, campaignName }: { campaignId: string; campaignName: string }) {
  const { data, status } = useLiveStream<PlayerLiveState>(`/api/live/${campaignId}?view=table`);
  const combat: PublicCombatState | null = data?.combat ?? null;
  const handle = useRef<LiveCanvasHandle | null>(null);
  const [controls, setControls] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    let timer = setTimeout(() => setControls(false), 3000);
    const show = () => {
      setControls(true);
      clearTimeout(timer);
      timer = setTimeout(() => setControls(false), 3000);
    };
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    window.addEventListener("pointermove", show);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", show);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };

  return (
    <div className={cn("fixed inset-0 bg-[#060504] text-white", !controls && "cursor-none")}>
      {data?.map ? (
        <LiveCanvas state={data} exploredReveal={0.5} handleRef={handle} turnTokenIds={combat?.currentTokenIds}
          areaOverlays={combat?.areas.map((a) => ({ geometry: a.geometry, label: a.caster_name ? `${a.name} · ${a.caster_name}` : a.name }))}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center text-center">
          <p className="font-display text-3xl font-semibold">{campaignName}</p>
          <p className="mt-2 text-white/50">
            {data ? "Nessuna mappa in gioco: mettine una in gioco dall'editor." : "Collegamento…"}
          </p>
        </div>
      )}

      {combat?.combat && data?.map ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 p-4 pr-32">
          <div className="inline-flex max-w-full rounded-3xl bg-black/70 px-4 py-2 ring-1 ring-white/10 backdrop-blur">
            <InitiativeBar state={combat} variant="table" />
          </div>
        </div>
      ) : null}

      <TableRolls campaignId={campaignId} />

      <div
        className={cn(
          "absolute right-4 top-4 flex items-center gap-2 transition-opacity duration-300",
          controls ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <span
          className={cn(
            "mr-1 size-2.5 rounded-full",
            status === "open" ? "bg-emerald-400" : "animate-pulse bg-amber-400",
          )}
        />
        {data?.map ? (
          <button
            type="button"
            title="Adatta allo schermo"
            onClick={() => handle.current?.fit()}
            className="inline-flex size-10 items-center justify-center rounded-xl bg-black/70 text-white/85 backdrop-blur hover:bg-black/90"
          >
            <Expand size={18} />
          </button>
        ) : null}
        <button
          type="button"
          title={fullscreen ? "Esci da schermo intero" : "Schermo intero"}
          onClick={toggleFullscreen}
          className="inline-flex size-10 items-center justify-center rounded-xl bg-black/70 text-white/85 backdrop-blur hover:bg-black/90"
        >
          {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
      </div>
    </div>
  );
}
