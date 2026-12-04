"use client";

import { useEffect, useState } from "react";
import { Hourglass, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function format(totalSeconds: number) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

type TimerState = { elapsed: number; startedAt: number | null };

function load(key: string): TimerState {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    if (raw && typeof raw.elapsed === "number") return raw;
  } catch {
    // Valore assente o corrotto: si riparte da zero.
  }
  return { elapsed: 0, startedAt: null };
}

/**
 * Cronometro della sessione di gioco. Lo stato è salvato nel browser per
 * sessione, così sopravvive al cambio di fase e al ricaricamento della pagina.
 */
export function SessionTimer({ sessionId }: { sessionId: string }) {
  const key = `lm-timer-${sessionId}`;
  const [state, setState] = useState<TimerState>({ elapsed: 0, startedAt: null });
  const [now, setNow] = useState(0);

  // Ripristino dallo storage dopo il montaggio (non disponibile lato server).
  useEffect(() => {
    const saved = load(key);
    const id = requestAnimationFrame(() => {
      setState(saved);
      setNow(Date.now());
    });
    return () => cancelAnimationFrame(id);
  }, [key]);

  const running = state.startedAt !== null;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running]);

  function update(next: TimerState) {
    setState(next);
    setNow(Date.now());
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Niente persistenza: il timer vale solo per questa pagina.
    }
  }

  const seconds =
    state.elapsed + (running ? Math.max(0, Math.floor((now - state.startedAt!) / 1000)) : 0);

  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "inline-flex size-10 items-center justify-center rounded-xl ring-1 ring-inset transition-colors",
          running
            ? "animate-ember bg-accent text-on-accent ring-transparent"
            : "bg-surface-2 text-text-muted ring-border",
        )}
      >
        <Hourglass size={18} />
      </span>
      <span className="font-mono text-2xl font-semibold tabular-nums text-text sm:text-3xl">
        {format(seconds)}
      </span>
      <div className="flex gap-1.5">
        <Button
          type="button"
          size="sm"
          variant={running ? "secondary" : "primary"}
          onClick={() =>
            running
              ? update({ elapsed: seconds, startedAt: null })
              : update({ elapsed: state.elapsed, startedAt: Date.now() })
          }
        >
          {running ? <Pause /> : <Play />}
          {running ? "Pausa" : seconds > 0 ? "Riprendi" : "Avvia"}
        </Button>
        {seconds > 0 ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8"
            title="Azzera"
            aria-label="Azzera timer"
            onClick={() => update({ elapsed: 0, startedAt: null })}
          >
            <RotateCcw />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
