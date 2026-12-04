"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Minus, Plus, Skull, X } from "lucide-react";
import { crFromNumber, encounterXp } from "@/lib/rules/dnd5e/statblock";
import { Select } from "@/components/ui/field";
import { setEncounterMonster, type EncounterScope } from "./encounter-actions";

export interface EncounterMonsterRow {
  monsterId: string;
  name: string;
  cr: number;
  xp: number;
  quantity: number;
}

const fmt = new Intl.NumberFormat("it-IT");

/** Mostri previsti in un incontro, con i PE totali (somma dei PE dei mostri). */
export function EncounterMonsters({
  campaignId,
  encounterId,
  scope,
  rows,
  monsters,
}: {
  campaignId: string;
  encounterId: string;
  scope: EncounterScope;
  rows: EncounterMonsterRow[];
  monsters: { id: string; name: string; cr: number; xp: number }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function set(monsterId: string, quantity: number) {
    setError(null);
    setBusy(true);
    try {
      await setEncounterMonster(campaignId, encounterId, scope, monsterId, quantity);
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modifica non riuscita.");
    } finally {
      setBusy(false);
    }
  }

  const total = encounterXp(rows);
  const present = new Set(rows.map((r) => r.monsterId));

  return (
    <div className="mb-4 rounded-xl border border-border bg-surface p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-text">
          <Skull size={14} className="text-text-muted" /> Mostri
        </p>
        <span className="flex items-center gap-2 text-xs text-text-muted">
          {busy ? <Loader2 size={12} className="animate-spin" /> : null}
          {rows.length ? `${fmt.format(total)} PE totali` : null}
        </span>
      </div>
      {rows.length ? (
        <ul className="mb-2 space-y-1">
          {rows.map((r) => (
            <li key={r.monsterId} className="flex items-center gap-2 text-sm">
              <div className="flex items-center rounded-lg ring-1 ring-border">
                <button
                  type="button"
                  aria-label="Uno in meno"
                  disabled={busy}
                  onClick={() => void set(r.monsterId, r.quantity - 1)}
                  className="px-1.5 py-1 text-text-muted hover:text-text disabled:opacity-40"
                >
                  <Minus size={13} />
                </button>
                <span className="w-6 text-center font-semibold tabular-nums">{r.quantity}</span>
                <button
                  type="button"
                  aria-label="Uno in più"
                  disabled={busy || r.quantity >= 99}
                  onClick={() => void set(r.monsterId, r.quantity + 1)}
                  className="px-1.5 py-1 text-text-muted hover:text-text disabled:opacity-40"
                >
                  <Plus size={13} />
                </button>
              </div>
              <Link href={`/campaigns/${campaignId}/bestiary/${r.monsterId}`} className="min-w-0 flex-1 truncate hover:text-accent">
                {r.name}
              </Link>
              <span className="shrink-0 text-xs text-text-muted">
                GS {crFromNumber(r.cr)} · {fmt.format(r.xp * r.quantity)} PE
              </span>
              <button
                type="button"
                aria-label={`Togli ${r.name}`}
                disabled={busy}
                onClick={() => void set(r.monsterId, 0)}
                className="rounded p-1 text-text-muted hover:text-danger"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {monsters.length ? (
        <Select
          className="min-h-9 py-1.5"
          value=""
          disabled={busy}
          onChange={(e) => {
            if (e.target.value) void set(e.target.value, 1);
          }}
        >
          <option value="">+ Aggiungi un mostro dal bestiario…</option>
          {monsters
            .filter((m) => !present.has(m.id))
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (GS {crFromNumber(m.cr)}, {fmt.format(m.xp)} PE)
              </option>
            ))}
        </Select>
      ) : (
        <p className="text-xs text-text-muted">
          Il bestiario è vuoto:{" "}
          <Link href={`/campaigns/${campaignId}/bestiary`} className="text-accent hover:underline">
            aggiungi mostri dalla SRD
          </Link>
          .
        </p>
      )}
      {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
    </div>
  );
}
