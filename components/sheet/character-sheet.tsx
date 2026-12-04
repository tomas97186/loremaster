"use client";

import { useState, type ReactNode } from "react";
import { Check, Pencil } from "lucide-react";
import type { SheetLiveState } from "@/lib/sheets/types";
import { useLiveStream } from "@/lib/live/use-live";
import { cn } from "@/lib/utils";
import { SheetProvider, useSheet, type SheetVariant } from "./sheet-context";
import { Vitals } from "./vitals";
import { SummarySection } from "./summary-section";
import { AbilitiesSection } from "./abilities-section";
import { AttacksSection } from "./attacks-section";
import { SpellsSection } from "./spells-section";
import { InventorySection } from "./inventory-section";
import { LogList, NotesSection, RollsFeed } from "./notes-section";

/** Si collega al canale live della scheda. */
export function useSheetStream(campaignId: string, characterId: string | null) {
  return useLiveStream<SheetLiveState>(characterId ? `/api/live/${campaignId}/sheet?character=${characterId}` : null);
}

/** Scheda completa: per il DM (desktop) o per il giocatore (telefono). */
export function CharacterSheet({
  campaignId,
  state,
  variant,
  header,
  footer,
}: {
  campaignId: string;
  state: SheetLiveState;
  variant: SheetVariant;
  /** Contenuto extra in testa (es. il pulsante di chiusura sul telefono). */
  header?: ReactNode;
  /** Sul telefono: in fondo al riepilogo (es. account ed esci). */
  footer?: ReactNode;
}) {
  if (!state.character) return null;
  return (
    <SheetProvider campaignId={campaignId} state={state} character={state.character} variant={variant}>
      {variant === "phone" ? <PhoneLayout header={header} footer={footer} /> : <DesktopLayout />}
    </SheetProvider>
  );
}

function EditToggle({ className }: { className?: string }) {
  const { editing, setEditing } = useSheet();
  return (
    <button
      type="button"
      onClick={() => setEditing(!editing)}
      aria-pressed={editing}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold ring-1 transition-colors",
        editing ? "bg-accent text-on-accent ring-accent" : "bg-surface-2 text-text ring-border",
        className,
      )}
    >
      {editing ? <Check size={16} /> : <Pencil size={15} />}
      {editing ? "Fatto" : "Modifica"}
    </button>
  );
}

const PHONE_TABS = [
  { id: "summary", label: "Riepilogo" },
  { id: "abilities", label: "Abilità" },
  { id: "attacks", label: "Attacchi" },
  { id: "spells", label: "Incantesimi" },
  { id: "inventory", label: "Inventario" },
  { id: "notes", label: "Note" },
] as const;

type PhoneTab = (typeof PHONE_TABS)[number]["id"];

function PhoneLayout({ header, footer }: { header?: ReactNode; footer?: ReactNode }) {
  const { ch, state, comp } = useSheet();
  const [tab, setTab] = useState<PhoneTab>("summary");

  return (
    <div className="flex h-full flex-col">
      {/* in alto, sempre visibili: identità, PF, CA, velocità, iniziativa */}
      <div className="shrink-0 border-b border-border bg-surface px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="mb-2 flex items-center gap-2">
          {header}
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg font-semibold leading-tight">{ch.name}</p>
            <p className="truncate text-xs text-text-muted">
              {ch.sheet.classes.map((c) => `${c.name} ${c.level}`).join(" / ") || "Senza classe"} · liv. {comp.totalLevel}
            </p>
          </div>
          <EditToggle />
        </div>
        <Vitals compact />
        <nav className="-mx-3 mt-2 flex gap-1 overflow-x-auto px-3 [scrollbar-width:none]" role="tablist">
          {PHONE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "min-h-9 shrink-0 rounded-full px-3.5 text-sm font-medium",
                tab === t.id ? "bg-accent text-on-accent" : "bg-surface-2 text-text-muted",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3">
        {tab === "summary" ? (
          <>
            <SummarySection />
            <h3 className="mb-2 mt-5 font-display text-[15px] font-semibold">Ultimi tiri</h3>
            <RollsFeed rolls={state.rolls} limit={8} />
            {footer}
          </>
        ) : tab === "abilities" ? (
          <AbilitiesSection />
        ) : tab === "attacks" ? (
          <AttacksSection />
        ) : tab === "spells" ? (
          <SpellsSection />
        ) : tab === "inventory" ? (
          <InventorySection />
        ) : (
          <>
            <NotesSection />
            <h3 className="mb-2 mt-5 font-display text-[15px] font-semibold">Registro modifiche</h3>
            <LogList log={state.log.slice(0, 15)} />
          </>
        )}
      </div>
    </div>
  );
}

const DESKTOP_TABS = [
  { id: "attacks", label: "Attacchi" },
  { id: "spells", label: "Incantesimi" },
  { id: "inventory", label: "Inventario" },
  { id: "notes", label: "Note" },
  { id: "rolls", label: "Tiri" },
  { id: "log", label: "Registro" },
] as const;

type DesktopTab = (typeof DESKTOP_TABS)[number]["id"];

function DesktopLayout() {
  const { state } = useSheet();
  const [tab, setTab] = useState<DesktopTab>("attacks");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card">
        <div className="min-w-0 flex-1">
          <Vitals />
        </div>
        <EditToggle />
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Box>
            <SummarySection />
          </Box>
          <Box>
            <AbilitiesSection />
          </Box>
        </div>
        <Box className="self-start">
          <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-border bg-surface-2/70 p-1 text-sm" role="tablist">
            {DESKTOP_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "rounded-lg px-3 py-1.5 font-medium transition-colors",
                  tab === t.id ? "bg-surface text-text shadow-card ring-1 ring-border" : "text-text-muted hover:text-text",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === "attacks" ? (
            <AttacksSection />
          ) : tab === "spells" ? (
            <SpellsSection />
          ) : tab === "inventory" ? (
            <InventorySection />
          ) : tab === "notes" ? (
            <NotesSection />
          ) : tab === "rolls" ? (
            <RollsFeed rolls={state.rolls} limit={30} />
          ) : (
            <LogList log={state.log} />
          )}
        </Box>
      </div>
    </div>
  );
}

function Box({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("rounded-2xl border border-border bg-surface p-4 shadow-card", className)}>{children}</section>;
}
