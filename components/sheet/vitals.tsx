"use client";

import { useState } from "react";
import { Footprints, Heart, HeartCrack, Minus, Plus, Shield, Sparkles, Zap } from "lucide-react";
import { formatModifier } from "@/lib/rules/dnd5e/core";
import { HP_STATUS_LABEL, hpStatus } from "@/lib/rules/dnd5e/hp";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { SheetDialog } from "./roll-dialog";
import { NumberField } from "./fields";

/** Barra sempre visibile: PF con −/+, CA, velocità, iniziativa. */
export function Vitals({ compact }: { compact?: boolean }) {
  const { ch, comp, requestRoll, distance, stats, editing } = useSheet();
  const [hpMode, setHpMode] = useState<"damage" | "heal" | null>(null);
  const status = hpStatus({ current: ch.hp_current, max: ch.hp_max, deathSaves: ch.death_saves });
  const pct = ch.hp_max > 0 ? Math.min(100, (ch.hp_current / ch.hp_max) * 100) : 0;

  return (
    <div className={cn("grid gap-2", !compact && "sm:grid-cols-[minmax(0,1fr)_auto]")}>
      {/* PF */}
      <div className="flex items-stretch gap-1.5 rounded-2xl bg-surface-2 p-1.5 ring-1 ring-border">
        <button
          type="button"
          aria-label="Danni"
          onClick={() => setHpMode("damage")}
          className="inline-flex w-12 shrink-0 items-center justify-center rounded-xl bg-danger/15 text-danger active:scale-95"
        >
          <Minus size={22} />
        </button>
        <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl bg-surface px-2 py-1.5 text-center">
          <div
            className={cn(
              "absolute inset-y-0 left-0 opacity-20 transition-[width] duration-500",
              status === "unhurt" || status === "wounded" ? "bg-success" : "bg-danger",
            )}
            style={{ width: `${pct}%` }}
          />
          <p className="relative flex items-baseline justify-center gap-1 font-display tabular-nums">
            <Heart size={14} className="self-center text-danger" />
            <span className="text-2xl font-bold leading-none">{ch.hp_current}</span>
            <span className="text-sm text-text-muted">/ {ch.hp_max}</span>
            {ch.hp_temp > 0 ? <span className="text-sm font-semibold text-info">+{ch.hp_temp}</span> : null}
          </p>
          <p className="relative text-[11px] font-medium uppercase tracking-wide text-text-muted">
            {comp.dead ? "Morto (indebolimento)" : HP_STATUS_LABEL[status]}
          </p>
        </div>
        <button
          type="button"
          aria-label="Cure"
          onClick={() => setHpMode("heal")}
          className="inline-flex w-12 shrink-0 items-center justify-center rounded-xl bg-success/15 text-success active:scale-95"
        >
          <Plus size={22} />
        </button>
      </div>

      {/* CA, velocità, iniziativa */}
      <div className={cn("grid grid-cols-3 gap-1.5", !compact && "sm:w-64")}>
        <Stat icon={<Shield size={13} />} label="CA">
          {editing ? (
            <NumberField
              ariaLabel="Classe Armatura"
              value={ch.armor_class}
              min={0}
              max={99}
              onCommit={(v) => v != null && void stats({ armor_class: v })}
              className="h-8 text-lg font-bold"
            />
          ) : (
            <span className="text-xl font-bold">{ch.armor_class}</span>
          )}
        </Stat>
        <Stat icon={<Footprints size={13} />} label="Velocità">
          {editing ? (
            <NumberField
              ariaLabel="Velocità in caselle"
              value={ch.speed}
              min={0}
              max={200}
              onCommit={(v) => v != null && void stats({ speed: v })}
              className="h-8 text-lg font-bold"
            />
          ) : (
            <span className={cn("text-base font-bold", comp.speedCells < ch.speed && "text-danger")}>
              {distance(comp.speedCells)}
            </span>
          )}
        </Stat>
        <button
          type="button"
          onClick={() => requestRoll({ type: "d20", label: "Iniziativa", modifier: comp.initiative })}
          className="rounded-2xl bg-surface-2 px-1 py-1.5 text-center ring-1 ring-border active:scale-95"
        >
          <span className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
            <Zap size={13} /> Iniz.
          </span>
          <span className="font-display text-xl font-bold tabular-nums">{formatModifier(comp.initiative)}</span>
        </button>
      </div>
      {editing ? (
        <p className="text-xs text-text-muted sm:col-span-2">
          Velocità in caselle (1 casella = {distance(1)}). L&apos;indebolimento la riduce di una casella per livello.
        </p>
      ) : null}

      {hpMode ? <HpDialog mode={hpMode} onClose={() => setHpMode(null)} /> : null}
    </div>
  );
}

function Stat({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-surface-2 px-1 py-1.5 text-center ring-1 ring-border">
      <span className="flex items-center justify-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
        {icon} {label}
      </span>
      <span className="font-display tabular-nums">{children}</span>
    </div>
  );
}

function HpDialog({ mode: initial, onClose }: { mode: "damage" | "heal"; onClose: () => void }) {
  const { ch, hp } = useSheet();
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"damage" | "heal" | "temp">(initial);
  const n = Math.trunc(Number(amount));
  const valid = amount !== "" && Number.isFinite(n) && n > 0;

  const apply = async (value: number) => {
    if (value <= 0) return;
    onClose();
    await hp(mode, value);
  };

  const tabs = [
    { id: "damage", label: "Danni", icon: HeartCrack, cls: "bg-danger text-white" },
    { id: "heal", label: "Cura", icon: Heart, cls: "bg-success text-white" },
    { id: "temp", label: "PF temp.", icon: Sparkles, cls: "bg-info text-white" },
  ] as const;

  return (
    <SheetDialog title={`Punti ferita · ${ch.hp_current}/${ch.hp_max}${ch.hp_temp ? ` (+${ch.hp_temp})` : ""}`} onClose={onClose}>
      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setMode(t.id)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold",
              mode === t.id ? t.cls : "text-text-muted",
            )}
          >
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) void apply(n);
        }}
        className="flex gap-2"
      >
        <input
          autoFocus
          inputMode="numeric"
          pattern="[0-9]*"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder="0"
          aria-label="Quantità"
          className="h-14 w-full min-w-0 rounded-2xl border border-border bg-surface-2 px-4 text-center font-display text-3xl font-bold tabular-nums text-text focus:border-accent focus:outline-none"
        />
        <button
          type="submit"
          disabled={!valid}
          className="h-14 shrink-0 rounded-2xl bg-accent px-5 text-base font-semibold text-on-accent disabled:opacity-40"
        >
          Applica
        </button>
      </form>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {[1, 2, 5, 10].map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void apply(q)}
            className="h-11 rounded-xl bg-surface-2 font-mono text-base font-semibold ring-1 ring-border active:scale-95"
          >
            {mode === "damage" ? "−" : "+"}
            {q}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-text-muted">
        {mode === "damage"
          ? "I danni consumano prima i PF temporanei. A 0 PF ogni danno è un fallimento contro la morte."
          : mode === "heal"
            ? "Le cure non superano i PF massimi e, da 0 PF, azzerano i tiri contro la morte."
            : "I PF temporanei non si sommano: resta il valore più alto."}
      </p>
    </SheetDialog>
  );
}
