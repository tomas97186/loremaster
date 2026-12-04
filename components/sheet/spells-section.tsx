"use client";

import { useState } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { ABILITY_LABEL, formatModifier, type Spell } from "@/lib/rules/dnd5e";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { Empty, NumberField, Pips, SectionTitle, SmallButton, TextField } from "./fields";
import { Labeled } from "./summary-section";
import { OverrideField } from "./abilities-section";
import { AreaFields } from "./area-fields";
import { EffectFields, MECHANIC_OPTIONS, mechanicOf } from "./effect-fields";
import { SpellCompendiumPicker, SpellDescription } from "./spell-compendium";
import { mechanicLabel } from "@/lib/spells/catalog";

const LEVEL_LABEL = (l: number) => (l === 0 ? "Trucchetti" : `${l}° livello`);

export function SpellsSection() {
  const { ch, comp, editing, ops, requestRoll } = useSheet();
  const [picking, setPicking] = useState(false);
  const sc = ch.sheet.spellcasting;
  const anySlots = comp.slots.some((s) => s.max > 0) || comp.pact.count > 0;

  const setUsed = (i: number, used: number) => ops([{ op: "set", path: ["spellcasting", "slotsUsed", i], value: used }]);

  const byLevel = new Map<number, Spell[]>();
  for (const s of [...sc.spells].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "it"))) {
    byLevel.set(s.level, [...(byLevel.get(s.level) ?? []), s]);
  }

  return (
    <div>
      {comp.spellcasting.length === 0 && !editing ? (
        <Empty>Nessuna classe incantatrice. Puoi comunque annotare incantesimi (es. da talenti o specie) con &quot;Modifica&quot;.</Empty>
      ) : null}

      {comp.spellcasting.length ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {comp.spellcasting.map((s) => (
            <div key={s.classId} className="rounded-2xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <p className="text-xs text-text-muted">
                {s.className} · {ABILITY_LABEL[s.ability].long}
              </p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-surface py-1.5 text-center ring-1 ring-border">
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">CD</span>
                  <span className="font-display text-lg font-bold">{s.saveDc}</span>
                </div>
                <button
                  type="button"
                  onClick={() => requestRoll({ type: "d20", label: `Attacco con incantesimo (${s.className})`, modifier: s.attack })}
                  className="rounded-xl bg-surface py-1.5 text-center ring-1 ring-border active:scale-95"
                >
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">Attacco</span>
                  <span className="font-display text-lg font-bold">{formatModifier(s.attack)}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {anySlots || editing ? <SectionTitle>Slot incantesimo</SectionTitle> : null}
      <div className="space-y-1.5">
        {comp.slots.map((s, i) =>
          s.max > 0 || (editing && i < 9) ? (
            <div key={s.level} className="flex items-center gap-3 rounded-xl bg-surface-2/60 px-2.5 py-2 ring-1 ring-border">
              <span className="w-16 shrink-0 text-sm font-medium">{s.level}° liv.</span>
              {editing ? (
                <NumberField
                  nullable
                  placeholder={String(s.max)}
                  ariaLabel={`Slot di ${s.level}° livello (a mano)`}
                  value={sc.slotsOverride?.[i] ?? null}
                  min={0}
                  max={20}
                  onCommit={(v) => {
                    const next = [...(sc.slotsOverride ?? Array(9).fill(null))];
                    next[i] = v;
                    void ops([{ op: "set", path: ["spellcasting", "slotsOverride"], value: next.every((x) => x == null) ? null : next }]);
                  }}
                  className="h-8 w-16"
                />
              ) : (
                <Pips max={s.max} used={Math.min(s.used, s.max)} label={`slot di ${s.level}° livello`} onChange={(u) => void setUsed(i, u)} />
              )}
            </div>
          ) : null,
        )}
        {comp.pact.count > 0 ? (
          <div className="flex items-center gap-3 rounded-xl bg-surface-2/60 px-2.5 py-2 ring-1 ring-border">
            <span className="w-16 shrink-0 text-sm font-medium">Patto {comp.pact.level}°</span>
            <Pips
              max={comp.pact.count}
              used={Math.min(comp.pact.used, comp.pact.count)}
              tone="info"
              label="slot del patto"
              onChange={(u) => void ops([{ op: "set", path: ["spellcasting", "pactUsed"], value: u }])}
            />
          </div>
        ) : null}
      </div>
      {editing ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <OverrideField label="CD incantesimi (a mano)" field="spellSaveDc" />
          <OverrideField label="Attacco incantesimi (a mano)" field="spellAttack" />
        </div>
      ) : null}
      {editing ? (
        <p className="mt-1.5 text-xs text-text-muted">
          Slot calcolati con la tabella del multiclasse 2024 (livello da incantatore {comp.casterLevel}). Scrivi un numero per
          sovrascriverlo, svuota il campo per tornare al calcolo.
        </p>
      ) : null}

      <SectionTitle
        action={
          <span className="flex gap-1.5">
            <SmallButton onClick={() => setPicking(true)}>
              <BookOpen /> Dal compendio
            </SmallButton>
            {editing ? (
              <SmallButton
                ariaLabel="Incantesimo a mano"
                onClick={() => ops([{ op: "add", list: "spellcasting.spells", value: { name: "Nuovo incantesimo", level: 1 } }])}
              >
                <Plus />
              </SmallButton>
            ) : null}
          </span>
        }
      >
        Incantesimi
      </SectionTitle>
      {picking ? <SpellCompendiumPicker onClose={() => setPicking(false)} /> : null}
      {sc.spells.length === 0 ? <Empty>Nessun incantesimo: aggiungili dal compendio.</Empty> : null}
      <div className="space-y-3">
        {[...byLevel.entries()].map(([level, spells]) => (
          <div key={level}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">{LEVEL_LABEL(level)}</p>
            <div className="space-y-1.5">
              {spells.map((s) => (editing ? <SpellEditor key={s.id} spell={s} /> : <SpellRow key={s.id} spell={s} />))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SpellRow({ spell: s }: { spell: Spell }) {
  const { ops, campaignId } = useSheet();
  const [open, setOpen] = useState(false);
  const mech = mechanicLabel(s);
  return (
    <details
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className={cn("rounded-xl bg-surface-2/60 ring-1 ring-border", !s.prepared && s.level > 0 && "opacity-60")}
    >
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-2.5 text-sm">
        {s.level > 0 ? (
          <button
            type="button"
            aria-label={s.prepared ? "Preparato" : "Non preparato"}
            aria-pressed={s.prepared}
            onClick={(e) => {
              e.preventDefault();
              void ops([{ op: "set", path: ["spellcasting", "spells", s.id, "prepared"], value: !s.prepared }]);
            }}
            className={cn("size-4 shrink-0 rounded-full ring-2", s.prepared ? "bg-accent ring-accent/30" : "ring-border-strong")}
          />
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{s.name}</span>
          {s.info ? <span className="block truncate text-[11px] text-text-muted">{s.info}</span> : null}
        </span>
        {mech ? (
          <span className={cn("rounded px-1 text-[10px] font-bold", s.effect?.kind === "heal" ? "bg-success/15 text-success" : "bg-danger/15 text-danger")}>
            {mech}
          </span>
        ) : null}
        {s.concentration ? <span className="rounded bg-info/15 px-1 text-[10px] font-bold text-info">C</span> : null}
        {s.ritual ? <span className="rounded bg-gold-soft px-1 text-[10px] font-bold text-gold">R</span> : null}
      </summary>
      {open ? (
        <div className="space-y-2 px-2.5 pb-2.5">
          {s.notes ? <p className="whitespace-pre-wrap text-sm text-text-muted">{s.notes}</p> : null}
          {s.ref ? <SpellDescription campaignId={campaignId} refId={s.ref} /> : null}
          {!s.ref && !s.notes ? <p className="text-xs text-text-muted">Nessuna descrizione.</p> : null}
        </div>
      ) : null}
    </details>
  );
}

function SpellEditor({ spell: s }: { spell: Spell }) {
  const { ops, ch } = useSheet();
  const set = (field: string, value: unknown) => ops([{ op: "set", path: ["spellcasting", "spells", s.id, field], value }]);
  const casters = ch.sheet.classes.filter((c) => c.caster !== "none");
  return (
    <div className="space-y-2 rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
      <div className="grid grid-cols-[minmax(0,1fr)_4rem_auto] items-end gap-2">
        <Labeled label="Nome">
          <TextField value={s.name} onCommit={(v) => void set("name", v)} />
        </Labeled>
        <Labeled label="Livello" center>
          <NumberField value={s.level} min={0} max={9} onCommit={(v) => v != null && void set("level", v)} />
        </Labeled>
        <SmallButton tone="danger" ariaLabel="Rimuovi" onClick={() => void ops([{ op: "remove", list: "spellcasting.spells", id: s.id }])}>
          <Trash2 />
        </SmallButton>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={s.prepared} onChange={(e) => void set("prepared", e.target.checked)} className="size-4" /> Preparato
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={s.concentration} onChange={(e) => void set("concentration", e.target.checked)} className="size-4" />{" "}
          Concentrazione
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={s.ritual} onChange={(e) => void set("ritual", e.target.checked)} className="size-4" /> Rituale
        </label>
        {casters.length > 1 ? (
          <select
            value={s.classId ?? ""}
            onChange={(e) => void set("classId", e.target.value || null)}
            className="h-8 rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
          >
            <option value="">Classe…</option>
            {casters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      <Labeled label="In combattimento">
        <select
          value={mechanicOf(s)}
          onChange={(e) => {
            const v = e.target.value;
            void ops([
              { op: "set", path: ["spellcasting", "spells", s.id, "area"], value: v === "area" ? {} : null },
              { op: "set", path: ["spellcasting", "spells", s.id, "effect"], value: v && v !== "area" ? { kind: v } : null },
            ]);
          }}
          className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
        >
          {MECHANIC_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </Labeled>
      {s.area ? (
        <AreaFields
          area={s.area}
          kind={s.level === 0 ? "cantrip" : "spell"}
          set={(field, value) => void ops([{ op: "set", path: ["spellcasting", "spells", s.id, "area", field], value }])}
          toggle={(on) => void set("area", on ? {} : null)}
        />
      ) : s.effect ? (
        <div className="rounded-lg border border-dashed border-border p-2">
          <EffectFields
            effect={s.effect}
            cantrip={s.level === 0}
            set={(field, value) => void ops([{ op: "set", path: ["spellcasting", "spells", s.id, "effect", field], value }])}
          />
        </div>
      ) : null}
      <TextField value={s.info} maxLength={400} onCommit={(v) => void set("info", v)} placeholder="1 azione · 36 m · V, S · Istantanea" />
      <TextField multiline rows={2} maxLength={1000} value={s.notes} onCommit={(v) => void set("notes", v)} placeholder="Note, effetto…" />
    </div>
  );
}
