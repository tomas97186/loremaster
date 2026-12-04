"use client";

import { AREA_SHAPES, AREA_SHAPE_LABEL, AREA_SIZE_LABEL } from "@/lib/combat/area";
import { ABILITIES, ABILITY_LABEL, DAMAGE_TYPES } from "@/lib/rules/dnd5e";
import type { AreaSpec } from "@/lib/rules/dnd5e/sheet";
import { NumberField, TextField } from "./fields";
import { Labeled } from "./summary-section";

const selectCls = "h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text";

/**
 * Campi di un'area d'effetto con tiro salvezza (Fase E), per incantesimi e attacchi.
 * `set(field, value)` scrive dentro `area`; `toggle(on)` crea o toglie l'area.
 */
export function AreaFields({
  area,
  kind,
  set,
  toggle,
}: {
  area: AreaSpec | null;
  kind: "spell" | "attack" | "cantrip";
  set: (field: keyof AreaSpec, value: unknown) => void;
  toggle: (on: boolean) => void;
}) {
  return (
    <div className="rounded-lg border border-dashed border-border p-2">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!area} onChange={(e) => toggle(e.target.checked)} className="size-4" />
        Ad area con tiro salvezza {kind === "attack" ? "(es. Soffio)" : "(es. Palla di Fuoco)"}
      </label>
      {area ? (
        <div className="mt-2 space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <Labeled label="Forma">
              <select value={area.shape} onChange={(e) => set("shape", e.target.value)} className={selectCls}>
                {AREA_SHAPES.map((s) => (
                  <option key={s} value={s}>
                    {AREA_SHAPE_LABEL[s]}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label={`${AREA_SIZE_LABEL[area.shape]} (m)`}>
              <NumberField decimal value={area.size} min={0} max={1000} onCommit={(v) => set("size", v ?? 0)} />
            </Labeled>
            {area.shape === "line" ? (
              <Labeled label="Larghezza (m)">
                <NumberField decimal value={area.width} min={0} max={100} onCommit={(v) => set("width", v ?? 1.5)} />
              </Labeled>
            ) : area.shape === "cone" || area.shape === "emanation" ? (
              <p className="self-end pb-2 text-xs text-text-muted">Parte da chi la crea.</p>
            ) : (
              <Labeled label="Gittata (m, 0 = da sé)">
                <NumberField decimal value={area.range} min={0} max={10000} onCommit={(v) => set("range", v ?? 0)} />
              </Labeled>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Labeled label="Tiro salvezza">
              <select value={area.save} onChange={(e) => set("save", e.target.value)} className={selectCls}>
                {ABILITIES.map((a) => (
                  <option key={a} value={a}>
                    {ABILITY_LABEL[a].long}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="CD">
              <select value={area.dc} onChange={(e) => set("dc", e.target.value)} className={selectCls}>
                <option value="spell">Incantesimi</option>
                {kind === "attack" ? <option value="ability">8 + comp. + car.</option> : null}
                <option value="fixed">Fissa</option>
              </select>
            </Labeled>
            {area.dc === "fixed" ? (
              <Labeled label="Valore CD">
                <NumberField value={area.dcFixed} min={1} max={40} onCommit={(v) => set("dcFixed", v ?? 13)} />
              </Labeled>
            ) : (
              <Labeled label="Tempo">
                <select value={area.castTime} onChange={(e) => set("castTime", e.target.value)} className={selectCls}>
                  <option value="action">Azione</option>
                  <option value="bonus">Azione bonus</option>
                </select>
              </Labeled>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Labeled label="Danni">
              <TextField value={area.damage} maxLength={60} onCommit={(v) => set("damage", v.replace(/\s+/g, ""))} placeholder="8d6" />
            </Labeled>
            <Labeled label="Tipo">
              <select value={area.damageType} onChange={(e) => set("damageType", e.target.value)} className={selectCls}>
                <option value="">—</option>
                {DAMAGE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="Se riesce">
              <select value={area.onSave} onChange={(e) => set("onSave", e.target.value)} className={selectCls}>
                <option value="half">Metà danni</option>
                <option value="none">Nessun danno</option>
              </select>
            </Labeled>
          </div>
          {kind === "spell" ? (
            <Labeled label="Dadi in più per livello di slot superiore">
              <TextField value={area.upcastDice} maxLength={20} onCommit={(v) => set("upcastDice", v.replace(/\s+/g, ""))} placeholder="1d6" />
            </Labeled>
          ) : null}
          {kind === "cantrip" ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={area.cantripScaling} onChange={(e) => set("cantripScaling", e.target.checked)} className="size-4" />
              Dadi che crescono al 5°, 11° e 17° livello
            </label>
          ) : null}
          {area.dc === "fixed" ? (
            <Labeled label="Tempo">
              <select value={area.castTime} onChange={(e) => set("castTime", e.target.value)} className={selectCls}>
                <option value="action">Azione</option>
                <option value="bonus">Azione bonus</option>
              </select>
            </Labeled>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
