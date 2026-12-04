"use client";

import { EyeOff } from "lucide-react";
import { formatRelative } from "@/lib/utils";
import { conditionLabel } from "@/lib/rules/dnd5e";
import type { LogEntry, RollEntry } from "@/lib/sheets/types";
import { useSheet } from "./sheet-context";
import { Empty, SectionTitle, TextField } from "./fields";
import { cn } from "@/lib/utils";

export function NotesSection() {
  const { ch, ops } = useSheet();
  const fields = [
    { key: "features", label: "Privilegi di classe e specie", placeholder: "Es. Attacco furtivo 3d6, Scurovisione 18 m…" },
    { key: "traits", label: "Personalità e aspetto", placeholder: "Tratti, ideali, legami, difetti…" },
    { key: "notes", label: "Note", placeholder: "Appunti di gioco" },
  ] as const;
  return (
    <div>
      {fields.map((f) => (
        <div key={f.key}>
          <SectionTitle>{f.label}</SectionTitle>
          <TextField
            multiline
            rows={5}
            maxLength={20000}
            value={ch.sheet[f.key]}
            placeholder={f.placeholder}
            ariaLabel={f.label}
            onCommit={(v) => void ops([{ op: "set", path: [f.key], value: v }])}
          />
        </div>
      ))}
    </div>
  );
}

export function RollsFeed({ rolls, limit = 12 }: { rolls: RollEntry[]; limit?: number }) {
  const { showRoll } = useSheet();
  if (rolls.length === 0) return <Empty>Ancora nessun tiro.</Empty>;
  return (
    <ul className="space-y-1.5">
      {rolls.slice(0, limit).map((r) => (
        <li key={r.id}>
          <button
            type="button"
            onClick={() => showRoll(r)}
            className="flex w-full items-center gap-3 rounded-xl bg-surface-2/60 px-2.5 py-1.5 text-left ring-1 ring-border"
          >
            <span
              className={cn(
                "w-10 shrink-0 text-center font-display text-xl font-bold tabular-nums",
                r.detail.critical === "success" ? "text-gold" : r.detail.critical === "fail" ? "text-danger" : "text-text",
              )}
            >
              {r.total}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 truncate text-sm">
                {r.visibility === "dm" ? <EyeOff size={12} className="shrink-0 text-text-muted" /> : null}
                <span className="truncate">{r.reason ?? r.formula}</span>
              </span>
              <span className="block truncate text-xs text-text-muted">
                {r.character_name ?? r.user_name ?? "DM"} · {formatRelative(r.created_at)}
                {r.detail.manual ? " · dadi fisici" : ""}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const KIND_LABEL: Record<string, string> = {
  sheet: "Scheda modificata",
  stats: "Statistiche",
  damage: "Danni",
  heal: "Cure",
  temp: "PF temporanei",
  short_rest: "Riposo breve",
  long_rest: "Riposo lungo",
  hit_die: "Dado vita",
  death_save: "Tiro contro la morte",
};

function show(v: unknown): string {
  if (v == null || v === "") return "—";
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === "string" ? conditionLabel(x) : show(x))).join(", ") : "—";
  if (typeof v === "object") return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "sì" : "no";
  const s = String(v);
  return s.length > 60 ? `${s.slice(0, 57)}…` : s;
}

export function LogList({ log }: { log: LogEntry[] }) {
  if (log.length === 0) return <Empty>Nessuna modifica registrata.</Empty>;
  return (
    <ul className="space-y-1.5">
      {log.map((l) => (
        <li key={l.id} className="rounded-xl bg-surface-2/60 px-2.5 py-2 text-sm ring-1 ring-border">
          <p className="flex justify-between gap-2">
            <span className="font-medium">{KIND_LABEL[l.kind] ?? l.kind}</span>
            <span className="shrink-0 text-xs text-text-muted">
              {l.user_name ?? "?"} · {formatRelative(l.created_at)}
            </span>
          </p>
          <ul className="mt-0.5 space-y-0.5 text-xs text-text-muted">
            {Object.entries(l.diff).map(([k, v]) => (
              <li key={k} className="truncate">
                <span className="font-mono">{k}</span>:{" "}
                {v && typeof v === "object" && "from" in (v as object)
                  ? `${show((v as { from: unknown }).from)} → ${show((v as { to: unknown }).to)}`
                  : show(v)}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

