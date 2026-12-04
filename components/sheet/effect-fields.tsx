"use client";

import { ABILITIES, ABILITY_LABEL, CONDITIONS, DAMAGE_TYPES } from "@/lib/rules/dnd5e";
import type { SpellEffect } from "@/lib/rules/dnd5e/sheet";
import { NumberField, TextField } from "./fields";
import { Labeled } from "./summary-section";

const selectCls = "h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text";

const KIND_HINT: Record<SpellEffect["kind"], string> = {
  attack: "Tiro per colpire con incantesimo (Dardo di Fuoco, Raggio Rovente).",
  save: "Uno o più bersagli scelti fanno un TS (Fiamma Sacra, Blocca Persone).",
  auto: "Colpisce senza tiro, dardi da distribuire (Dardo Incantato).",
  heal: "Cura uno o più bersagli (Cura Ferite, Parola Guaritrice).",
};

/** Campi di un incantesimo su bersagli scelti. `set` scrive dentro `effect`. */
export function EffectFields({
  effect: e,
  cantrip,
  set,
}: {
  effect: SpellEffect;
  cantrip: boolean;
  set: (field: keyof SpellEffect, value: unknown) => void;
}) {
  const countLabel = e.kind === "attack" ? "Raggi" : e.kind === "auto" ? "Dardi" : "Bersagli max";
  return (
    <div className="space-y-2">
      <p className="text-xs text-text-muted">{KIND_HINT[e.kind]}</p>
      <div className="grid grid-cols-3 gap-2">
        {e.kind === "attack" ? (
          <Labeled label="Attacco">
            <select value={e.attackKind} onChange={(ev) => set("attackKind", ev.target.value)} className={selectCls}>
              <option value="ranged">A distanza</option>
              <option value="melee">In mischia</option>
            </select>
          </Labeled>
        ) : null}
        <Labeled label="Gittata (m)">
          <NumberField decimal value={e.range} min={0} max={10000} onCommit={(v) => set("range", v ?? 1.5)} />
        </Labeled>
        <Labeled label={countLabel}>
          <NumberField value={e.count} min={1} max={20} onCommit={(v) => set("count", v ?? 1)} />
        </Labeled>
        {!cantrip ? (
          <Labeled label="+ per livello slot">
            <NumberField value={e.countUpcast} min={0} max={10} onCommit={(v) => set("countUpcast", v ?? 0)} />
          </Labeled>
        ) : null}
      </div>
      {e.kind === "save" ? (
        <div className="grid grid-cols-3 gap-2">
          <Labeled label="Tiro salvezza">
            <select value={e.save} onChange={(ev) => set("save", ev.target.value)} className={selectCls}>
              {ABILITIES.map((a) => (
                <option key={a} value={a}>
                  {ABILITY_LABEL[a].long}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="CD">
            <select value={e.dc} onChange={(ev) => set("dc", ev.target.value)} className={selectCls}>
              <option value="spell">Incantesimi</option>
              <option value="fixed">Fissa</option>
            </select>
          </Labeled>
          {e.dc === "fixed" ? (
            <Labeled label="Valore CD">
              <NumberField value={e.dcFixed} min={1} max={40} onCommit={(v) => set("dcFixed", v ?? 13)} />
            </Labeled>
          ) : (
            <Labeled label="Se riesce">
              <select value={e.onSave} onChange={(ev) => set("onSave", ev.target.value)} className={selectCls}>
                <option value="none">Nessun danno</option>
                <option value="half">Metà danni</option>
              </select>
            </Labeled>
          )}
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        <Labeled label={e.kind === "heal" ? "Cure" : e.kind === "attack" ? "Danni per raggio" : e.kind === "auto" ? "Danni per dardo" : "Danni"}>
          <TextField value={e.damage} maxLength={60} onCommit={(v) => set("damage", v.replace(/\s+/g, ""))} placeholder={e.kind === "save" ? "nessuno" : "1d10"} />
        </Labeled>
        {e.kind !== "heal" ? (
          <Labeled label="Tipo">
            <select value={e.damageType} onChange={(ev) => set("damageType", ev.target.value)} className={selectCls}>
              <option value="">—</option>
              {DAMAGE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </Labeled>
        ) : null}
        {!cantrip ? (
          <Labeled label="+ per livello slot">
            <TextField value={e.upcastDice} maxLength={20} onCommit={(v) => set("upcastDice", v.replace(/\s+/g, ""))} placeholder="1d6" />
          </Labeled>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {e.kind !== "heal" ? (
          <Labeled label={e.kind === "attack" ? "Condizione se colpisce" : "Condizione se fallisce"}>
            <select value={e.condition ?? ""} onChange={(ev) => set("condition", ev.target.value || null)} className={selectCls}>
              <option value="">Nessuna</option>
              {CONDITIONS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Labeled>
        ) : null}
        <Labeled label="Tempo">
          <select value={e.castTime} onChange={(ev) => set("castTime", ev.target.value)} className={selectCls}>
            <option value="action">Azione</option>
            <option value="bonus">Azione bonus</option>
          </select>
        </Labeled>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={e.addAbility} onChange={(ev) => set("addAbility", ev.target.checked)} className="size-4" />
          + modificatore da incantatore
        </label>
        {cantrip ? (
          <>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={e.cantripScaling} onChange={(ev) => set("cantripScaling", ev.target.checked)} className="size-4" />
              Dadi che crescono (5°, 11°, 17°)
            </label>
            {e.kind === "attack" ? (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={e.countScaling} onChange={(ev) => set("countScaling", ev.target.checked)} className="size-4" />
                Raggi che crescono (5°, 11°, 17°)
              </label>
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

export const MECHANIC_OPTIONS = [
  { value: "", label: "Nessuna (a mano)" },
  { value: "area", label: "Area con tiro salvezza" },
  { value: "attack", label: "Attacco con incantesimo" },
  { value: "save", label: "TS di bersagli scelti" },
  { value: "auto", label: "Colpisce sempre (dardi)" },
  { value: "heal", label: "Cura" },
] as const;

export type MechanicChoice = (typeof MECHANIC_OPTIONS)[number]["value"];

export function mechanicOf(s: { area: unknown; effect: SpellEffect | null }): MechanicChoice {
  return s.area ? "area" : (s.effect?.kind ?? "");
}
