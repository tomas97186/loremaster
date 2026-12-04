"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, Loader2, Plus, Search } from "lucide-react";
import { CREATURE_TYPES, CR_TABLE, crFromNumber, statblockSubtitle, typeSizeLabel, type Statblock } from "@/lib/rules/dnd5e";
import type { SrdIndexEntry } from "@/lib/monsters/srd";
import { Input, Select } from "@/components/ui/field";
import { Badge, EmptyState } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatblockView } from "@/components/statblock/statblock-view";
import { cn } from "@/lib/utils";
import { getSrdStatblock, importSrdMonster } from "./actions";

export interface BestiaryRow {
  id: string;
  name: string;
  source: "srd" | "homebrew";
  srdKey: string | null;
  crValue: number;
  xp: number;
  type: string;
  size: string;
  imageUrl: string | null;
}

interface Filters {
  q: string;
  type: string;
  crMin: string;
  crMax: string;
}

const NO_FILTERS: Filters = { q: "", type: "", crMin: "", crMax: "" };

function matches(f: Filters, row: { name: string; type: string; crValue: number }) {
  if (f.q && !row.name.toLowerCase().includes(f.q.trim().toLowerCase())) return false;
  if (f.type && row.type.toLowerCase() !== f.type) return false;
  if (f.crMin !== "" && row.crValue < Number(f.crMin)) return false;
  if (f.crMax !== "" && row.crValue > Number(f.crMax)) return false;
  return true;
}

const fmt = new Intl.NumberFormat("it-IT");

export function BestiaryBrowser({
  campaignId,
  monsters,
  srd,
}: {
  campaignId: string;
  monsters: BestiaryRow[];
  srd: SrdIndexEntry[];
}) {
  const [tab, setTab] = useState<"campaign" | "srd">(monsters.length ? "campaign" : "srd");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));

  const campaignRows = useMemo(() => monsters.filter((m) => matches(filters, m)), [monsters, filters]);
  const srdRows = useMemo(() => srd.filter((m) => matches(filters, m)), [srd, filters]);
  const imported = useMemo(
    () => new Map(monsters.filter((m) => m.srdKey).map((m) => [m.srdKey!, m.id])),
    [monsters],
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex gap-1 rounded-xl border border-border bg-surface-2/70 p-1 text-sm">
          {(
            [
              ["campaign", `Campagna (${monsters.length})`],
              ["srd", `Catalogo SRD 5.2 (${srd.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "rounded-lg px-3.5 py-1.5 font-medium transition-all",
                tab === id ? "bg-surface text-text shadow-card ring-1 ring-border" : "text-text-muted hover:text-text",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3">
        <div className="relative min-w-48 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input
            type="search"
            className="pl-9"
            placeholder="Cerca per nome…"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
          />
        </div>
        <Select className="w-44" value={filters.type} onChange={(e) => set({ type: e.target.value })} aria-label="Tipo">
          <option value="">Tutti i tipi</option>
          {CREATURE_TYPES.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </Select>
        <Select className="w-32" value={filters.crMin} onChange={(e) => set({ crMin: e.target.value })} aria-label="GS minimo">
          <option value="">GS da…</option>
          {CR_TABLE.map((c) => (
            <option key={c.cr} value={c.value}>
              GS ≥ {c.cr}
            </option>
          ))}
        </Select>
        <Select className="w-32" value={filters.crMax} onChange={(e) => set({ crMax: e.target.value })} aria-label="GS massimo">
          <option value="">GS fino a…</option>
          {CR_TABLE.map((c) => (
            <option key={c.cr} value={c.value}>
              GS ≤ {c.cr}
            </option>
          ))}
        </Select>
        {filters !== NO_FILTERS ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
            Azzera
          </Button>
        ) : null}
      </div>

      {tab === "campaign" ? (
        campaignRows.length ? (
          <MonsterTable
            rows={campaignRows.map((m) => ({
              key: m.id,
              name: m.name,
              type: m.type,
              size: m.size,
              crValue: m.crValue,
              xp: m.xp,
              href: `/campaigns/${campaignId}/bestiary/${m.id}`,
              badge: m.source === "srd" ? <Badge tone="info">SRD</Badge> : <Badge tone="gold">Homebrew</Badge>,
            }))}
          />
        ) : (
          <EmptyState
            title={monsters.length ? "Nessun mostro corrisponde ai filtri" : "Il bestiario è vuoto"}
            description={
              monsters.length
                ? "Prova a cambiare la ricerca."
                : "Aggiungi mostri dal catalogo SRD 5.2 o creane uno nuovo: poi potrai piazzarli sulle mappe."
            }
            action={
              monsters.length ? undefined : (
                <Button type="button" variant="secondary" onClick={() => setTab("srd")}>
                  Apri il catalogo SRD
                </Button>
              )
            }
          />
        )
      ) : (
        <SrdTable campaignId={campaignId} rows={srdRows} imported={imported} />
      )}
    </div>
  );
}

interface TableRow {
  key: string;
  name: string;
  type: string;
  size: string;
  crValue: number;
  xp: number;
  href?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

function MonsterTable({ rows }: { rows: TableRow[] }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
      <table className="w-full text-sm">
        <thead className="bg-surface-2/60 text-left text-xs uppercase tracking-wide text-text-muted">
          <tr>
            <th className="px-4 py-2.5 font-semibold">Nome</th>
            <th className="hidden px-3 py-2.5 font-semibold sm:table-cell">Tipo</th>
            <th className="w-16 px-3 py-2.5 text-center font-semibold">GS</th>
            <th className="hidden w-24 px-3 py-2.5 text-right font-semibold md:table-cell">PE</th>
            <th className="px-3 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-border/70 hover:bg-surface-2/40">
              <td className="px-4 py-2">
                {r.href ? (
                  <Link href={r.href} className="font-medium text-text hover:text-accent">
                    {r.name}
                  </Link>
                ) : (
                  <span className="font-medium text-text">{r.name}</span>
                )}
                <span className="block text-xs text-text-muted sm:hidden">
                  {typeSizeLabel(r.type, r.size)}
                </span>
              </td>
              <td className="hidden px-3 py-2 text-text-muted sm:table-cell">
                {typeSizeLabel(r.type, r.size)}
              </td>
              <td className="px-3 py-2 text-center font-semibold tabular-nums">{crFromNumber(r.crValue)}</td>
              <td className="hidden px-3 py-2 text-right tabular-nums text-text-muted md:table-cell">{fmt.format(r.xp)}</td>
              <td className="px-3 py-2">
                <div className="flex items-center justify-end gap-1.5">
                  {r.badge}
                  {r.actions}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PAGE = 60;

function SrdTable({
  campaignId,
  rows,
  imported,
}: {
  campaignId: string;
  rows: SrdIndexEntry[];
  imported: Map<string, string>;
}) {
  const router = useRouter();
  const [limit, setLimit] = useState(PAGE);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [added, setAdded] = useState<Map<string, string>>(new Map());
  const [preview, setPreview] = useState<{ key: string; name: string; statblock: Statblock | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  async function add(key: string) {
    setError(null);
    setBusyKey(key);
    try {
      const r = await importSrdMonster(campaignId, key);
      setAdded((m) => new Map(m).set(key, r.id));
      startTransition(() => router.refresh());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Importazione non riuscita.");
    } finally {
      setBusyKey(null);
    }
  }

  async function openPreview(key: string, name: string) {
    setPreview({ key, name, statblock: null });
    try {
      const r = await getSrdStatblock(key);
      setPreview((p) => (p?.key === key && r ? { key, name: r.name, statblock: r.statblock } : p));
    } catch {
      setPreview(null);
      setError("Anteprima non disponibile.");
    }
  }

  if (rows.length === 0) return <EmptyState title="Nessuna voce corrisponde ai filtri" description="Prova a cambiare la ricerca." />;

  const visible = rows.slice(0, limit);
  return (
    <>
      {error ? <p className="mb-3 text-sm text-danger">{error}</p> : null}
      <MonsterTable
        rows={visible.map((m) => {
          const id = imported.get(m.key) ?? added.get(m.key);
          return {
            key: m.key,
            name: m.name,
            type: m.type,
            size: m.size,
            crValue: m.crValue,
            xp: m.xp,
            actions: (
              <>
                <Button type="button" size="sm" variant="ghost" onClick={() => void openPreview(m.key, m.name)} title="Anteprima">
                  <Eye />
                  <span className="hidden lg:inline">Anteprima</span>
                </Button>
                {id ? (
                  <Link
                    href={`/campaigns/${campaignId}/bestiary/${id}`}
                    className="inline-flex h-8 items-center gap-1 rounded-xl px-3 text-sm font-medium text-success hover:bg-surface-2"
                  >
                    <Check size={15} /> <span className="hidden sm:inline">Nel bestiario</span>
                  </Link>
                ) : (
                  <Button type="button" size="sm" variant="secondary" disabled={busyKey === m.key} onClick={() => void add(m.key)}>
                    {busyKey === m.key ? <Loader2 className="animate-spin" /> : <Plus />}
                    <span className="hidden sm:inline">Aggiungi</span>
                  </Button>
                )}
              </>
            ),
          };
        })}
      />
      {rows.length > limit ? (
        <div className="mt-4 flex justify-center">
          <Button type="button" variant="secondary" onClick={() => setLimit((l) => l + PAGE)}>
            Mostra altri ({rows.length - limit})
          </Button>
        </div>
      ) : null}

      <Modal open={!!preview} onClose={() => setPreview(null)} size="lg" title={preview?.name}>
        {preview?.statblock ? (
          <>
            <StatblockView
              name={preview.name}
              statblock={preview.statblock}
              header={<p className="-mt-3 text-[13px] italic text-text-muted">{statblockSubtitle(preview.statblock)}</p>}
            />
            <div className="mt-5 flex justify-end">
              {imported.get(preview.key) ?? added.get(preview.key) ? (
                <p className="text-sm text-success">Già nel bestiario.</p>
              ) : (
                <Button type="button" disabled={busyKey === preview.key} onClick={() => void add(preview.key)}>
                  <Plus /> Aggiungi al bestiario
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="flex justify-center py-10 text-text-muted">
            <Loader2 className="animate-spin" />
          </div>
        )}
      </Modal>
    </>
  );
}
