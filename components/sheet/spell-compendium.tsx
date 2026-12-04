"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { spellCatalog, spellDetail } from "@/lib/spells/actions";
import {
  SPELL_CLASSES,
  SPELL_LEVEL_LABEL,
  mechanicLabel,
  normalize,
  sheetEntryFromCompendium,
  spellInfoLine,
  type CompendiumSpell,
  type SpellIndexEntry,
} from "@/lib/spells/catalog";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { SheetDialog } from "./roll-dialog";

// Cache per campagna: l'elenco SRD non cambia, quello della campagna si ricarica a ogni apertura.
const catalogCache = new Map<string, SpellIndexEntry[]>();
const detailCache = new Map<string, CompendiumSpell | null>();

/** Testo SRD: toglie il markdown leggero (**grassetto**, _corsivo_). */
function plain(text: string) {
  return text.replace(/\*\*_?|_?\*\*/g, "").replace(/(^|\s)_([^_]+)_/g, "$1$2");
}

/** Descrizione dal compendio, caricata solo quando serve. */
export function SpellDescription({ campaignId, refId }: { campaignId: string; refId: string }) {
  const key = `${campaignId}|${refId}`;
  const [spell, setSpell] = useState<CompendiumSpell | null | undefined>(detailCache.get(key));
  useEffect(() => {
    if (detailCache.has(key)) return;
    let alive = true;
    spellDetail(campaignId, refId)
      .then((s) => {
        detailCache.set(key, s);
        if (alive) setSpell(s);
      })
      .catch(() => alive && setSpell(null));
    return () => {
      alive = false;
    };
  }, [campaignId, refId, key]);

  if (spell === undefined) return <p className="text-xs text-text-muted">Caricamento…</p>;
  if (spell === null) return <p className="text-xs text-text-muted">Voce non trovata nel compendio.</p>;
  return (
    <div className="space-y-1.5 text-sm">
      <p className="text-xs text-text-muted">
        {SPELL_LEVEL_LABEL(spell.level)}
        {spell.school ? ` · ${spell.school}` : ""}
        {spell.nameEn && spell.nameEn !== spell.name ? ` · ${spell.nameEn}` : ""}
      </p>
      {spell.components ? <p className="text-xs text-text-muted">Componenti: {spell.components}</p> : null}
      {spell.reaction ? <p className="text-xs text-text-muted">Reazione: {spell.reaction}</p> : null}
      <p className="whitespace-pre-wrap leading-relaxed">{plain(spell.desc)}</p>
      {spell.higher ? (
        <p className="whitespace-pre-wrap leading-relaxed">
          <span className="font-semibold">A livelli superiori. </span>
          {plain(spell.higher)}
        </p>
      ) : null}
    </div>
  );
}

/** Elenco degli incantesimi della campagna e della SRD, da aggiungere alla scheda. */
export function SpellCompendiumPicker({ onClose }: { onClose: () => void }) {
  const { campaignId, ch, ops, notify } = useSheet();
  const [all, setAll] = useState<SpellIndexEntry[] | null>(catalogCache.get(campaignId) ?? null);
  const [q, setQ] = useState("");
  const [level, setLevel] = useState<number | null>(null);
  const myClasses = useMemo(
    () => [...new Set(ch.sheet.classes.filter((c) => c.caster !== "none" && c.key).map((c) => c.key!))],
    [ch.sheet.classes],
  );
  const [cls, setCls] = useState<string>(myClasses.length ? "mine" : "");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    spellCatalog(campaignId)
      .then((list) => {
        if (!alive) return;
        if (!list) {
          notify("Compendio non disponibile.");
          return;
        }
        catalogCache.set(campaignId, list);
        setAll(list);
      })
      .catch(() => alive && notify("Connessione persa: riprova."));
    return () => {
      alive = false;
    };
  }, [campaignId, notify]);

  const inSheet = useMemo(() => new Set(ch.sheet.spellcasting.spells.map((s) => s.ref).filter(Boolean)), [ch.sheet.spellcasting.spells]);

  const shown = useMemo(() => {
    if (!all) return [];
    const needle = normalize(q.trim());
    const classes = cls === "mine" ? myClasses : cls ? [cls] : [];
    return all
      .filter((s) => level == null || s.level === level)
      .filter((s) => !classes.length || s.source === "campaign" || s.classes.some((c) => classes.includes(c)))
      .filter((s) => !needle || normalize(s.name).includes(needle) || normalize(s.nameEn).includes(needle))
      .sort((a, b) => a.level - b.level || Number(a.source === "srd") - Number(b.source === "srd") || a.name.localeCompare(b.name, "it"));
  }, [all, q, level, cls, myClasses]);

  async function add(s: SpellIndexEntry) {
    setAdding(s.ref);
    // Con più classi incantatrici: la prima che ha l'incantesimo nella sua lista.
    const casters = ch.sheet.classes.filter((c) => c.caster !== "none");
    const owner = casters.length > 1 ? (casters.find((c) => c.key && s.classes.includes(c.key)) ?? null) : null;
    const ok = await ops([{ op: "add", list: "spellcasting.spells", value: { ...sheetEntryFromCompendium(s), classId: owner?.id ?? null } }]);
    setAdding(null);
    if (ok) notify(`${s.name} aggiunto.`, "info");
  }

  const chip = (active: boolean) =>
    cn("h-8 shrink-0 rounded-lg px-2.5 text-xs font-medium ring-1", active ? "bg-accent text-on-accent ring-accent" : "bg-surface-2 ring-border");

  return (
    <SheetDialog title="Aggiungi dal compendio" onClose={onClose}>
      <div className="space-y-2">
        <label className="relative block">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cerca (anche in inglese)…"
            className="h-10 w-full rounded-xl border border-border bg-surface-2/60 pl-9 pr-3 text-sm"
          />
        </label>
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          <button type="button" className={chip(level == null)} onClick={() => setLevel(null)}>
            Tutti
          </button>
          {Array.from({ length: 10 }, (_, l) => (
            <button key={l} type="button" className={chip(level === l)} onClick={() => setLevel(level === l ? null : l)}>
              {l === 0 ? "Trucchetti" : `${l}°`}
            </button>
          ))}
        </div>
        <select
          value={cls}
          onChange={(e) => setCls(e.target.value)}
          aria-label="Classe"
          className="h-9 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm"
        >
          {myClasses.length ? <option value="mine">Le classi del personaggio</option> : null}
          <option value="">Tutte le classi</option>
          {SPELL_CLASSES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>

        {!all ? (
          <p className="py-6 text-center text-sm text-text-muted">Caricamento…</p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-text-muted">Nessun incantesimo trovato.</p>
        ) : (
          <ul className="space-y-1">
            {shown.slice(0, 200).map((s) => {
              const mech = mechanicLabel(s);
              const has = inSheet.has(s.ref);
              return (
                <li key={s.ref} className="rounded-xl bg-surface-2/60 ring-1 ring-border">
                  <div className="flex items-center gap-2 px-2.5 py-1.5">
                    <button type="button" onClick={() => setOpen(open === s.ref ? null : s.ref)} className="min-w-0 flex-1 text-left">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{s.name}</span>
                        {s.source === "campaign" ? <span className="rounded bg-gold-soft px-1 text-[10px] font-bold text-gold">Campagna</span> : null}
                        {mech ? <span className="rounded bg-danger/15 px-1 text-[10px] font-bold text-danger">{mech}</span> : null}
                        {s.concentration ? <span className="rounded bg-info/15 px-1 text-[10px] font-bold text-info">C</span> : null}
                      </span>
                      <span className="block truncate text-xs text-text-muted">
                        {SPELL_LEVEL_LABEL(s.level)} · {spellInfoLine(s)}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={has ? "Già nella scheda" : `Aggiungi ${s.name}`}
                      disabled={adding === s.ref}
                      onClick={() => void add(s)}
                      className={cn(
                        "inline-flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 active:scale-95 disabled:opacity-50",
                        has ? "bg-success/15 text-success ring-success/30" : "bg-accent text-on-accent ring-accent",
                      )}
                      title={has ? "Già nella scheda: aggiungine un'altra copia" : "Aggiungi"}
                    >
                      {has ? <Check size={16} /> : <Plus size={16} />}
                    </button>
                  </div>
                  {open === s.ref ? (
                    <div className="border-t border-border px-2.5 py-2">
                      <SpellDescription campaignId={campaignId} refId={s.ref} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {shown.length > 200 ? <p className="text-center text-xs text-text-muted">Primi 200 risultati: affina la ricerca.</p> : null}
        <p className="pt-1 text-[11px] text-text-muted">
          Incantesimi SRD 5.2 (Wizards of the Coast, CC-BY-4.0), descrizioni in inglese. Gli altri li aggiunge il DM nella libreria della
          campagna.
        </p>
      </div>
    </SheetDialog>
  );
}
