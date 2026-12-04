"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, Plus, Search, Trash2 } from "lucide-react";
import {
  CAST_TIMES,
  CAST_TIME_LABEL,
  SPELL_CLASSES,
  SPELL_LEVEL_LABEL,
  SPELL_SCHOOLS,
  mechanicLabel,
  normalize,
  spellInfoLine,
  toIndexEntry,
  type CompendiumSpell,
  type SpellIndexEntry,
} from "@/lib/spells/catalog";
import { AreaSpecSchema, SpellEffectSchema } from "@/lib/rules/dnd5e/sheet";
import { Badge, EmptyState } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { AreaFields } from "@/components/sheet/area-fields";
import { EffectFields, MECHANIC_OPTIONS, mechanicOf } from "@/components/sheet/effect-fields";
import { SpellDescription } from "@/components/sheet/spell-compendium";
import { cn } from "@/lib/utils";
import { createCampaignSpell, deleteCampaignSpell, saveCampaignSpell } from "./actions";

export interface CampaignSpellRow {
  id: string;
  spell: CompendiumSpell;
}

export function SpellLibrary({ campaignId, campaign, srd }: { campaignId: string; campaign: CampaignSpellRow[]; srd: SpellIndexEntry[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<"campaign" | "srd">(campaign.length ? "campaign" : "srd");
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [cls, setCls] = useState("");
  const [editing, setEditing] = useState<CampaignSpellRow | null>(null);
  const [viewing, setViewing] = useState<SpellIndexEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const campaignEntries = useMemo(() => campaign.map((r) => ({ row: r, e: toIndexEntry(`camp:${r.id}`, "campaign", r.spell) })), [campaign]);
  const filter = (e: SpellIndexEntry) => {
    const needle = normalize(q.trim());
    if (needle && !normalize(e.name).includes(needle) && !normalize(e.nameEn).includes(needle)) return false;
    if (level !== "" && e.level !== Number(level)) return false;
    if (cls && !e.classes.includes(cls)) return false;
    return true;
  };

  function create(fromRef?: string) {
    setError(null);
    start(async () => {
      const res = await createCampaignSpell(campaignId, fromRef);
      if (!res.ok) setError(res.error);
      else if (res.data) {
        setViewing(null);
        setTab("campaign");
        setEditing({ id: res.data.id, spell: res.data.spell });
        router.refresh();
      }
    });
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" className="inline-flex gap-1 rounded-xl border border-border bg-surface-2/70 p-1 text-sm">
          {(
            [
              ["campaign", `Campagna (${campaign.length})`],
              ["srd", `SRD 5.2 (${srd.length})`],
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
        <Button type="button" size="sm" className="ml-auto" disabled={pending} onClick={() => create()}>
          <Plus /> Nuovo incantesimo
        </Button>
      </div>
      {error ? <p className="mb-3 text-sm text-danger">{error}</p> : null}

      <div className="mb-5 flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-3">
        <div className="relative min-w-48 flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input type="search" className="pl-9" placeholder="Cerca (anche in inglese)…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="w-36" value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Livello">
          <option value="">Tutti i livelli</option>
          {Array.from({ length: 10 }, (_, l) => (
            <option key={l} value={l}>
              {SPELL_LEVEL_LABEL(l)}
            </option>
          ))}
        </Select>
        <Select className="w-40" value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Classe">
          <option value="">Tutte le classi</option>
          {SPELL_CLASSES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </Select>
      </div>

      {tab === "campaign" ? (
        campaignEntries.filter((x) => filter(x.e)).length ? (
          <SpellList entries={campaignEntries.filter((x) => filter(x.e)).map((x) => x.e)} onOpen={(e) => setEditing(campaign.find((r) => `camp:${r.id}` === e.ref) ?? null)} />
        ) : (
          <EmptyState
            title={campaign.length ? "Nessun incantesimo corrisponde ai filtri" : "Nessun incantesimo homebrew"}
            description={
              campaign.length
                ? "Prova a cambiare la ricerca."
                : "Crea qui gli incantesimi che non sono nella SRD (o copia una voce SRD per modificarla): i giocatori li troveranno nel compendio della scheda."
            }
          />
        )
      ) : (
        <SpellList entries={srd.filter(filter)} onOpen={setViewing} />
      )}

      {viewing ? (
        <Modal open onClose={() => setViewing(null)} title={viewing.name} size="lg">
          <p className="mb-2 text-sm text-text-muted">{spellInfoLine(viewing)}</p>
          <SpellDescription campaignId={campaignId} refId={viewing.ref} />
          <div className="mt-4 flex justify-end">
            <Button type="button" variant="secondary" disabled={pending} onClick={() => create(viewing.ref)}>
              <Copy /> Copia nella campagna per modificarlo
            </Button>
          </div>
        </Modal>
      ) : null}

      {editing ? (
        <SpellEditorModal
          key={editing.id}
          campaignId={campaignId}
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function SpellList({ entries, onOpen }: { entries: SpellIndexEntry[]; onOpen: (e: SpellIndexEntry) => void }) {
  const sorted = [...entries].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "it"));
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
      <ul className="divide-y divide-border">
        {sorted.map((e) => {
          const mech = mechanicLabel(e);
          return (
            <li key={e.ref}>
              <button type="button" onClick={() => onOpen(e)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2/60">
                <span className="w-20 shrink-0 text-xs text-text-muted">{SPELL_LEVEL_LABEL(e.level)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">
                    {e.name}
                    {e.nameEn && e.nameEn !== e.name ? <span className="ml-1.5 text-xs font-normal text-text-muted">{e.nameEn}</span> : null}
                  </span>
                  <span className="block truncate text-xs text-text-muted">{spellInfoLine(e)}</span>
                </span>
                {mech ? <Badge tone={e.effect?.kind === "heal" ? "success" : "danger"}>{mech}</Badge> : null}
                {e.concentration ? <Badge tone="info">Conc.</Badge> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SpellEditorModal({
  campaignId,
  row,
  onClose,
  onSaved,
}: {
  campaignId: string;
  row: CampaignSpellRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [s, setS] = useState<CompendiumSpell>(row.spell);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof CompendiumSpell>(k: K, v: CompendiumSpell[K]) => setS((cur) => ({ ...cur, [k]: v }));

  const save = () =>
    start(async () => {
      setError(null);
      const res = await saveCampaignSpell(campaignId, row.id, s);
      if (!res.ok) setError(res.error);
      else onSaved();
    });
  const remove = () =>
    window.confirm(`Eliminare «${s.name}» dalla libreria? Le schede che l'hanno già aggiunto lo conservano.`) &&
    start(async () => {
      const res = await deleteCampaignSpell(campaignId, row.id);
      if (!res.ok) setError(res.error);
      else onSaved();
    });

  return (
    <Modal open onClose={onClose} title="Incantesimo della campagna" size="lg">
      <div className="space-y-3 text-sm">
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_9rem_10rem]">
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Nome</span>
            <Input value={s.name} maxLength={120} onChange={(e) => set("name", e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Livello</span>
            <Select value={s.level} onChange={(e) => set("level", Number(e.target.value))}>
              {Array.from({ length: 10 }, (_, l) => (
                <option key={l} value={l}>
                  {SPELL_LEVEL_LABEL(l)}
                </option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Scuola</span>
            <Select value={s.school} onChange={(e) => set("school", e.target.value)}>
              <option value="">—</option>
              {SPELL_SCHOOLS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <div>
          <span className="mb-1 block text-xs text-text-muted">Classi</span>
          <div className="flex flex-wrap gap-1.5">
            {SPELL_CLASSES.map((c) => {
              const on = s.classes.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set("classes", on ? s.classes.filter((k) => k !== c.key) : [...s.classes, c.key].sort())}
                  className={cn("h-8 rounded-lg px-2.5 text-xs font-medium ring-1", on ? "bg-accent text-on-accent ring-accent" : "bg-surface-2 ring-border")}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Tempo di lancio</span>
            <div className="flex gap-2">
              <Select
                className="w-40"
                value={s.castTime}
                onChange={(e) => {
                  const v = e.target.value as CompendiumSpell["castTime"];
                  setS((cur) => ({ ...cur, castTime: v, castingText: v === "long" ? cur.castingText : CAST_TIME_LABEL[v] }));
                }}
              >
                {CAST_TIMES.map((t) => (
                  <option key={t} value={t}>
                    {CAST_TIME_LABEL[t]}
                  </option>
                ))}
              </Select>
              <Input value={s.castingText} maxLength={80} onChange={(e) => set("castingText", e.target.value)} placeholder="1 azione" />
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Gittata</span>
            <Input value={s.range} maxLength={80} onChange={(e) => set("range", e.target.value)} placeholder="18 m, Contatto, Personale…" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Componenti</span>
            <Input value={s.components} maxLength={300} onChange={(e) => set("components", e.target.value)} placeholder="V, S, M (…)" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-text-muted">Durata</span>
            <Input value={s.duration} maxLength={120} onChange={(e) => set("duration", e.target.value)} placeholder="Istantanea" />
          </label>
        </div>
        <div className="flex gap-4">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={s.concentration}
              onChange={(e) => set("concentration", e.target.checked)}
            />
            Concentrazione
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4" checked={s.ritual} onChange={(e) => set("ritual", e.target.checked)} />
            Rituale
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-xs text-text-muted">Descrizione</span>
          <Textarea rows={6} maxLength={20000} value={s.desc} onChange={(e) => set("desc", e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-text-muted">A livelli superiori</span>
          <Textarea rows={2} maxLength={4000} value={s.higher} onChange={(e) => set("higher", e.target.value)} />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs text-text-muted">In combattimento</span>
          <Select
            value={mechanicOf(s)}
            onChange={(e) => {
              const v = e.target.value;
              setS((cur) => ({
                ...cur,
                area: v === "area" ? AreaSpecSchema.parse({}) : null,
                effect: v && v !== "area" ? SpellEffectSchema.parse({ kind: v }) : null,
              }));
            }}
          >
            {MECHANIC_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </label>
        {s.area ? (
          <AreaFields
            area={s.area}
            kind={s.level === 0 ? "cantrip" : "spell"}
            set={(field, value) => setS((cur) => (cur.area ? { ...cur, area: { ...cur.area, [field]: value } } : cur))}
            toggle={(on) => setS((cur) => ({ ...cur, area: on ? AreaSpecSchema.parse({}) : null }))}
          />
        ) : s.effect ? (
          <div className="rounded-lg border border-dashed border-border p-2">
            <EffectFields
              effect={s.effect}
              cantrip={s.level === 0}
              set={(field, value) => setS((cur) => (cur.effect ? { ...cur, effect: { ...cur.effect, [field]: value } } : cur))}
            />
          </div>
        ) : null}

        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <div className="flex items-center gap-2 pt-1">
          <Button type="button" variant="ghost" disabled={pending} onClick={remove} className="text-danger">
            <Trash2 /> Elimina
          </Button>
          <Button type="button" variant="secondary" className="ml-auto" disabled={pending} onClick={onClose}>
            Chiudi
          </Button>
          <Button type="button" disabled={pending || !s.name.trim()} onClick={save}>
            Salva
          </Button>
        </div>
      </div>
    </Modal>
  );
}
