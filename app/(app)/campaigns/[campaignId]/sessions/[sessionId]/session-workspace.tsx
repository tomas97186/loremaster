"use client";

import { useState, type ReactNode } from "react";
import { Check, Dices, Feather, ScrollText, Settings2, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ResizableColumns } from "@/components/ui/resizable-columns";
import { cn } from "@/lib/utils";
import { setAssistantOpen, useAssistantOpen } from "./session-ui-store";
import { PHASE_PARAM, SESSION_PHASES, type SessionPhase } from "./phases";

const PHASES: Record<SessionPhase, { label: string; hint: string; icon: LucideIcon }> = {
  prep: { label: "Preparazione", hint: "Note, momenti chiave, incontri", icon: ScrollText },
  live: { label: "Al tavolo", hint: "Timer, diario, riferimenti", icon: Dices },
  recap: { label: "Resoconto", hint: "Cronaca e punti esperienza", icon: Feather },
};

/**
 * Le tre fasi di una sessione, in un'unica pagina: si passa dall'una
 * all'altra senza ricaricare (tutte restano montate, così timer ed editor
 * non perdono lo stato) e la fase corrente resta nell'URL (?fase=...).
 */
export function SessionWorkspace({
  initialPhase,
  done,
  prep,
  live,
  recap,
  assistant,
}: {
  initialPhase: SessionPhase;
  /** Fasi da segnare come completate nello stepper. */
  done: Partial<Record<SessionPhase, boolean>>;
  prep: ReactNode;
  live: ReactNode;
  recap: ReactNode;
  assistant: ReactNode;
}) {
  const [phase, setPhase] = useState<SessionPhase>(initialPhase);
  const assistantOpen = useAssistantOpen();

  function select(next: SessionPhase) {
    setPhase(next);
    const url = new URL(window.location.href);
    url.searchParams.set("fase", PHASE_PARAM[next]);
    window.history.replaceState(null, "", url);
  }

  const content: Record<SessionPhase, ReactNode> = { prep, live, recap };

  return (
    <div>
      <nav
        aria-label="Fasi della sessione"
        role="tablist"
        className="mb-6 grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-surface-2/60 p-1.5"
      >
        {SESSION_PHASES.map((key, i) => {
          const { label, hint, icon: Icon } = PHASES[key];
          const active = key === phase;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => select(key)}
              className={cn(
                "group relative flex flex-col items-center gap-1.5 overflow-hidden rounded-xl px-2 py-2.5 text-center transition-all duration-200 sm:flex-row sm:gap-3 sm:px-3 sm:text-left",
                active
                  ? "bg-surface shadow-card ring-1 ring-border"
                  : "text-text-muted hover:bg-surface/60 hover:text-text",
              )}
            >
              <span
                className={cn(
                  "relative inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors",
                  active ? "bg-gradient-accent text-on-accent shadow-[0_6px_14px_-6px_var(--color-accent)]" : "bg-surface text-text-muted ring-1 ring-inset ring-border",
                )}
              >
                <Icon size={17} />
                {done[key] && !active ? (
                  <span className="absolute -right-1 -top-1 inline-flex size-4 items-center justify-center rounded-full bg-success text-white ring-2 ring-surface-2">
                    <Check size={10} strokeWidth={3.5} />
                  </span>
                ) : null}
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block font-rune text-[10px] font-bold uppercase tracking-[0.16em] text-gold">
                  Fase {["I", "II", "III"][i]}
                </span>
                <span className={cn("block truncate font-display text-[15px] font-semibold", active ? "text-text" : "")}>
                  {label}
                </span>
                <span className="hidden truncate text-xs text-text-muted xl:block">{hint}</span>
              </span>
              <span className="text-[11px] font-semibold sm:hidden">{label}</span>
              {active ? (
                <span aria-hidden className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-gradient-accent" />
              ) : null}
            </button>
          );
        })}
      </nav>

      <ResizableColumns sideHidden={!assistantOpen}>
        <div className="@container min-w-0">
          {SESSION_PHASES.map((key) => (
            <div
              key={key}
              role="tabpanel"
              hidden={key !== phase}
              className={key === phase ? "animate-fade-in" : undefined}
            >
              {content[key]}
            </div>
          ))}
        </div>
        <div className="lg:sticky lg:top-6">{assistant}</div>
      </ResizableColumns>
    </div>
  );
}

/** Pulsante dell'intestazione che mostra/nasconde l'assistente a lato. */
export function AssistantToggle() {
  const open = useAssistantOpen();
  return (
    <Button
      type="button"
      size="sm"
      variant={open ? "secondary" : "primary"}
      onClick={() => setAssistantOpen(!open)}
      aria-pressed={open}
    >
      <Sparkles />
      {open ? "Nascondi assistente" : "Assistente"}
    </Button>
  );
}

/** Ingranaggio dell'intestazione: apre i dettagli della sessione (titolo, data, stato). */
export function SessionSettingsButton({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="secondary"
        className="size-8"
        title="Dettagli sessione"
        aria-label="Dettagli sessione"
        onClick={() => setOpen(true)}
      >
        <Settings2 />
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Dettagli sessione">
        {children}
      </Modal>
    </>
  );
}
