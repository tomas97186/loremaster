"use client";

import { useState } from "react";
import { EyeOff, X } from "lucide-react";
import { criticalFormula, d20Formula, type RollMode } from "@/lib/dice";
import { formatModifier } from "@/lib/rules/dnd5e/core";
import { rollDice } from "@/lib/sheets/actions";
import type { RollEntry } from "@/lib/sheets/types";
import { D20 } from "@/components/ui/d20";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";

export type RollRequest =
  | { type: "d20"; label: string; modifier: number }
  | { type: "damage"; label: string; formula: string }
  | { type: "plain"; label: string; formula: string };

/** Pannello in basso (telefono) o finestra (desktop) per lanciare un tiro. */
export function SheetDialog({
  title,
  onClose,
  children,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" aria-label="Chiudi" className="absolute inset-0 animate-fade-in bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative max-h-[85dvh] w-full max-w-md animate-scale-in overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-text shadow-pop sm:rounded-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0 font-display text-lg font-semibold">{title}</div>
          <button type="button" onClick={onClose} aria-label="Chiudi" className="-m-1 rounded-lg p-1.5 text-text-muted">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function RollDialog({
  request,
  onClose,
  onRolled,
}: {
  request: RollRequest;
  onClose: () => void;
  onRolled: (entry: RollEntry) => void;
}) {
  const { campaignId, ch, role, notify } = useSheet();
  return (
    <RollDialogView
      campaignId={campaignId}
      characterId={ch.id}
      isDm={role === "dm"}
      notify={notify}
      request={request}
      onClose={onClose}
      onRolled={onRolled}
    />
  );
}

/** Dialog di tiro senza scheda (es. mostri del DM). */
export function RollDialogView({
  campaignId,
  characterId,
  isDm,
  defaultSecret = false,
  notify,
  request,
  onClose,
  onRolled,
}: {
  campaignId: string;
  characterId: string | null;
  isDm: boolean;
  defaultSecret?: boolean;
  notify: (message: string) => void;
  request: RollRequest;
  onClose: () => void;
  onRolled: (entry: RollEntry) => void;
}) {
  const role = isDm ? "dm" : "player";
  const [manual, setManual] = useState("");
  const [secret, setSecret] = useState(defaultSecret);
  const [busy, setBusy] = useState(false);
  const [critical, setCritical] = useState(false);

  const formulaFor = (mode: RollMode) => {
    if (request.type === "d20") return d20Formula(request.modifier, mode);
    if (request.type === "damage" && critical) return criticalFormula(request.formula);
    return request.formula;
  };

  const go = async (mode: RollMode, manualValue: number | null) => {
    if (busy) return;
    setBusy(true);
    try {
      const formula = formulaFor(mode);
      const r = await rollDice(campaignId, {
        characterId,
        formula,
        reason: request.label + (mode === "advantage" ? " (vantaggio)" : mode === "disadvantage" ? " (svantaggio)" : "") + (critical ? " (critico)" : ""),
        visibility: secret ? "dm" : "public",
        manual: manualValue,
      });
      if (!r.ok) notify(r.error);
      else if (r.data) onRolled(r.data);
    } catch {
      notify("Connessione persa: riprova.");
    } finally {
      setBusy(false);
    }
  };

  const manualNumber = manual.trim() === "" ? null : Number(manual);

  return (
    <SheetDialog
      title={
        <span className="flex items-center gap-2">
          {request.label}
          {request.type === "d20" ? (
            <span className="rounded-lg bg-surface-2 px-2 py-0.5 font-mono text-base">{formatModifier(request.modifier)}</span>
          ) : (
            <span className="rounded-lg bg-surface-2 px-2 py-0.5 font-mono text-sm">{formulaFor("normal")}</span>
          )}
        </span>
      }
      onClose={onClose}
    >
      {request.type === "damage" ? (
        <label className="mb-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={critical} onChange={(e) => setCritical(e.target.checked)} className="size-5 accent-[var(--color-accent)]" />
          Colpo critico (dadi raddoppiati)
        </label>
      ) : null}

      {request.type === "d20" ? (
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => go("disadvantage", null)}
            className="min-h-14 rounded-2xl bg-surface-2 px-2 text-sm font-semibold text-text ring-1 ring-border active:scale-95"
          >
            Svantaggio
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => go("normal", null)}
            className="flex min-h-14 items-center justify-center gap-1.5 rounded-2xl bg-accent px-2 text-base font-semibold text-on-accent active:scale-95"
          >
            <D20 size={20} /> Tira
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => go("advantage", null)}
            className="min-h-14 rounded-2xl bg-surface-2 px-2 text-sm font-semibold text-text ring-1 ring-border active:scale-95"
          >
            Vantaggio
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => go("normal", null)}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-base font-semibold text-on-accent active:scale-95"
        >
          <D20 size={20} /> Tira {formulaFor("normal")}
        </button>
      )}

      <form
        className="mt-4 flex items-center gap-2 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (manualNumber == null || !Number.isFinite(manualNumber)) return;
          void go("normal", Math.trunc(manualNumber));
        }}
      >
        <label htmlFor="manual-roll" className="shrink-0 text-sm text-text-muted">
          Ho tirato
        </label>
        <input
          id="manual-roll"
          inputMode="numeric"
          pattern="-?[0-9]*"
          value={manual}
          onChange={(e) => setManual(e.target.value.replace(/[^0-9-]/g, ""))}
          placeholder={request.type === "d20" ? "d20" : "dadi"}
          className="h-12 w-20 min-w-0 rounded-xl border border-border bg-surface-2 px-3 text-center font-mono text-lg text-text focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || manualNumber == null}
          className="h-12 flex-1 rounded-xl bg-surface-3 px-3 text-sm font-semibold text-text ring-1 ring-border disabled:opacity-40"
        >
          Registra
        </button>
      </form>
      <p className="mt-2 text-xs text-text-muted">
        Con i dadi veri scrivi il risultato dei dadi: il modificatore lo aggiunge l&apos;app.
      </p>

      {role === "dm" ? (
        <label className="mt-3 flex items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} className="size-4" />
          <EyeOff size={14} /> Tiro segreto (solo DM)
        </label>
      ) : null}
    </SheetDialog>
  );
}

/** Risultato di un tiro in un riquadro grande. Un tocco lo chiude. */
export function RollResultCard({ entry, onClose }: { entry: RollEntry; onClose: () => void }) {
  const crit = entry.detail.critical;
  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-6" onClick={onClose}>
      <div className="absolute inset-0 animate-fade-in bg-black/40" />
      <div
        className={cn(
          "relative w-full max-w-xs animate-scale-in rounded-3xl border bg-surface p-6 text-center text-text shadow-pop",
          crit === "success" ? "border-gold ring-4 ring-gold/30" : crit === "fail" ? "border-danger ring-4 ring-danger/25" : "border-border",
        )}
      >
        <p className="truncate text-sm font-medium text-text-muted">{entry.reason ?? entry.formula}</p>
        <p
          className={cn(
            "my-2 font-display text-7xl font-bold leading-none tabular-nums",
            crit === "success" ? "text-gold" : crit === "fail" ? "text-danger" : "text-text",
          )}
        >
          {entry.total}
        </p>
        {crit ? (
          <p className={cn("text-sm font-bold uppercase tracking-wide", crit === "success" ? "text-gold" : "text-danger")}>
            {crit === "success" ? "20 naturale!" : "1 naturale"}
          </p>
        ) : null}
        <RollBreakdown entry={entry} className="mt-3 justify-center" />
        {entry.visibility === "dm" ? (
          <p className="mt-2 flex items-center justify-center gap-1 text-xs text-text-muted">
            <EyeOff size={12} /> segreto
          </p>
        ) : null}
        <p className="mt-4 text-xs text-text-muted">Tocca per chiudere</p>
      </div>
    </div>
  );
}

export function RollBreakdown({ entry, className }: { entry: RollEntry; className?: string }) {
  const d = entry.detail;
  return (
    <div className={cn("flex flex-wrap items-center gap-1 font-mono text-xs text-text-muted", className)}>
      <span>{entry.formula}</span>
      <span>→</span>
      {d.manual ? (
        <span className="rounded bg-surface-2 px-1">dadi fisici: {d.terms[0]?.subtotal}</span>
      ) : (
        d.terms.map((t, i) => (
          <span key={i} className="flex items-center gap-0.5">
            {i > 0 ? <span>{t.sign < 0 ? "−" : "+"}</span> : t.sign < 0 ? <span>−</span> : null}
            {t.dice.length ? (
              <span className="rounded bg-surface-2 px-1">
                [
                {t.dice.map((x, j) => (
                  <span key={j} className={cn(x.dropped && "line-through opacity-50")}>
                    {j > 0 ? "," : ""}
                    {x.value}
                  </span>
                ))}
                ]
              </span>
            ) : (
              <span>{Math.abs(t.subtotal)}</span>
            )}
          </span>
        ))
      )}
    </div>
  );
}
