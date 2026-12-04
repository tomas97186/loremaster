"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export const inputBase =
  "w-full min-w-0 rounded-lg border border-border bg-surface-2/60 px-2.5 text-text placeholder:text-text-muted/60 focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/15";

/**
 * Valore modificabile insieme da più persone: mentre lo stai modificando
 * resta il tuo, appena esci dal campo si salva e torna a seguire il server.
 */
function useCommitted<T>(value: T, commit: (v: T) => void, delay: number) {
  const [local, setLocal] = useState(value);
  const [dirty, setDirty] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(local);

  // Valore arrivato dal server: si aggiorna solo se non lo stai modificando.
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    if (!dirty) setLocal(value);
  }

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (dirty) {
      setDirty(false);
      if (latest.current !== value) commit(latest.current);
    }
  };

  const change = (v: T) => {
    latest.current = v;
    setLocal(v);
    setDirty(true);
    if (timer.current) clearTimeout(timer.current);
    if (delay > 0) {
      timer.current = setTimeout(() => {
        timer.current = null;
        commit(latest.current);
      }, delay);
    }
  };

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return { local, change, flush };
}

export function TextField({
  value,
  onCommit,
  placeholder,
  className,
  multiline,
  rows = 4,
  ariaLabel,
  maxLength = 200,
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
  rows?: number;
  ariaLabel?: string;
  maxLength?: number;
}) {
  // Si salva all'uscita dal campo o dopo una pausa nella digitazione.
  const { local, change, flush } = useCommitted(value, onCommit, multiline ? 1200 : 1500);
  if (multiline) {
    return (
      <textarea
        aria-label={ariaLabel}
        value={local}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        className={cn(inputBase, "resize-y py-2 text-sm leading-relaxed", className)}
      />
    );
  }
  return (
    <input
      aria-label={ariaLabel}
      value={local}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value)}
      onBlur={flush}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className={cn(inputBase, "h-10 text-sm", className)}
    />
  );
}

export function NumberField({
  value,
  onCommit,
  min,
  max,
  className,
  ariaLabel,
  nullable,
  placeholder,
  decimal,
}: {
  value: number | null;
  onCommit: (v: number | null) => void;
  min?: number;
  max?: number;
  className?: string;
  ariaLabel?: string;
  /** Campo vuoto = null (es. valori sovrascritti a mano). */
  nullable?: boolean;
  placeholder?: string;
  /** Ammette un decimale (es. metri: 1,5). */
  decimal?: boolean;
}) {
  const text = value == null ? "" : decimal ? String(value).replace(".", ",") : String(value);
  const { local, change, flush } = useCommitted<string>(
    text,
    (v) => {
      if (v.trim() === "" || v === "-") {
        if (nullable) onCommit(null);
        return;
      }
      let n = decimal ? Math.round(Number(v.replace(",", ".")) * 10) / 10 : Math.trunc(Number(v));
      if (!Number.isFinite(n)) return;
      if (min != null) n = Math.max(min, n);
      if (max != null) n = Math.min(max, n);
      onCommit(n);
    },
    0,
  );
  return (
    <input
      aria-label={ariaLabel}
      inputMode={decimal ? "decimal" : "numeric"}
      value={local}
      placeholder={placeholder}
      onChange={(e) => change(e.target.value.replace(decimal ? /[^0-9,.-]/g : /[^0-9-]/g, ""))}
      onBlur={flush}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className={cn(inputBase, "h-10 text-center font-mono text-sm tabular-nums", className)}
    />
  );
}

export function Stepper({
  value,
  onChange,
  min = 0,
  max = 99,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  label?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1" aria-label={label}>
      <button
        type="button"
        aria-label="Diminuisci"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-2 text-text ring-1 ring-border active:scale-90 disabled:opacity-30"
      >
        <Minus size={15} />
      </button>
      <span className="w-8 text-center font-mono text-sm tabular-nums">{value}</span>
      <button
        type="button"
        aria-label="Aumenta"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="inline-flex size-9 items-center justify-center rounded-lg bg-surface-2 text-text ring-1 ring-border active:scale-90 disabled:opacity-30"
      >
        <Plus size={15} />
      </button>
    </div>
  );
}

/** Pallini usati/disponibili (slot, risorse, dadi vita). Tocco = usa / recupera. */
export function Pips({
  max,
  used,
  onChange,
  label,
  tone = "accent",
}: {
  max: number;
  used: number;
  onChange: (used: number) => void;
  label: string;
  tone?: "accent" | "gold" | "info";
}) {
  if (max <= 0) return null;
  if (max > 12) {
    return (
      <span className="font-mono text-sm tabular-nums">
        <Stepper value={max - used} min={0} max={max} onChange={(left) => onChange(max - left)} label={label} />
        <span className="text-text-muted"> / {max}</span>
      </span>
    );
  }
  const fill = tone === "gold" ? "bg-gold" : tone === "info" ? "bg-info" : "bg-accent";
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {Array.from({ length: max }, (_, i) => {
        const available = i < max - used;
        return (
          <button
            key={i}
            type="button"
            aria-label={available ? `Usa (${label})` : `Recupera (${label})`}
            onClick={() => onChange(available ? used + 1 : used - 1)}
            className={cn(
              "size-7 rounded-full ring-2 transition-transform active:scale-90",
              available ? `${fill} ring-transparent` : "bg-transparent ring-border-strong",
            )}
          />
        );
      })}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 mt-5 flex items-center justify-between gap-2">
      <h3 className="font-display text-[15px] font-semibold text-text">{children}</h3>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border p-3 text-sm text-text-muted">{children}</p>;
}

export function SmallButton({
  children,
  onClick,
  tone = "neutral",
  disabled,
  className,
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  tone?: "neutral" | "accent" | "danger";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-transform active:scale-95 disabled:opacity-40 [&_svg]:size-4",
        tone === "accent"
          ? "bg-accent text-on-accent"
          : tone === "danger"
            ? "text-danger hover:bg-danger/10"
            : "bg-surface-2 text-text ring-1 ring-border hover:bg-surface-3",
        className,
      )}
    >
      {children}
    </button>
  );
}
