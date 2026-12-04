"use client";

import { Plus, Swords, Trash2 } from "lucide-react";
import { ABILITIES, ABILITY_LABEL, DAMAGE_TYPES, WEAPON_MASTERIES, formatModifier } from "@/lib/rules/dnd5e";
import { parseFormula } from "@/lib/dice";
import { rangeLabel } from "@/lib/combat/attack";
import { AREA_SHAPE_LABEL } from "@/lib/combat/area";
import { AreaFields } from "./area-fields";
import { useSheet } from "./sheet-context";
import { Empty, NumberField, SectionTitle, SmallButton, TextField } from "./fields";
import { Labeled } from "./summary-section";

const selectCls = "h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text";

function validFormula(f: string) {
  try {
    parseFormula(f);
    return true;
  } catch {
    return false;
  }
}

export function AttacksSection() {
  const { ch, comp, editing, ops, requestRoll } = useSheet();
  const attacks = ch.sheet.attacks;
  const perAction = ch.sheet.attacksPerAction;
  const set = (id: string, field: string, value: unknown) => ops([{ op: "set", path: ["attacks", id, field], value }]);

  return (
    <div>
      <SectionTitle
        action={
          editing ? (
            <SmallButton onClick={() => ops([{ op: "add", list: "attacks", value: { name: "Nuovo attacco" } }])}>
              <Plus /> Attacco
            </SmallButton>
          ) : null
        }
      >
        Attacchi
      </SectionTitle>
      {editing ? (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-2xl bg-surface-2/60 p-2.5 ring-1 ring-border">
          <div className="min-w-0">
            <p className="text-sm font-medium">Attacchi per Azione</p>
            <p className="text-xs text-text-muted">2 o più con Attacco Extra (es. Guerriero dal 5° livello).</p>
          </div>
          <NumberField
            ariaLabel="Attacchi per Azione"
            value={perAction}
            min={1}
            max={4}
            className="w-16 shrink-0"
            onCommit={(x) => void ops([{ op: "set", path: ["attacksPerAction"], value: x ?? 1 }])}
          />
        </div>
      ) : perAction > 1 ? (
        <p className="mb-2 text-xs text-text-muted">{perAction} attacchi con una sola Azione (Attacco Extra).</p>
      ) : null}
      {attacks.length === 0 ? <Empty>Nessun attacco. Premi &quot;Modifica&quot; per aggiungerne uno.</Empty> : null}

      <div className="space-y-2">
        {attacks.map((a) => {
          const v = comp.attacks.find((x) => x.id === a.id)!;
          const mastery = WEAPON_MASTERIES.find((m) => m.key === a.mastery);
          if (!editing) {
            return (
              <div key={a.id} className="rounded-2xl bg-surface-2/60 p-2.5 ring-1 ring-border">
                <div className="flex items-center gap-2">
                  <Swords size={16} className="shrink-0 text-text-muted" />
                  <p className="min-w-0 flex-1 truncate font-medium">{a.name || "Attacco"}</p>
                  <span className="shrink-0 text-xs text-text-muted">
                    {a.area ? `${AREA_SHAPE_LABEL[a.area.shape]} · TS` : rangeLabel(a)}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => requestRoll({ type: "d20", label: `${a.name || "Attacco"}: per colpire`, modifier: v.toHit })}
                    className="min-h-12 rounded-xl bg-surface px-2 text-center ring-1 ring-border active:scale-95"
                  >
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">Per colpire</span>
                    <span className="font-display text-lg font-bold">{formatModifier(v.toHit)}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!validFormula(v.damage)}
                    onClick={() => requestRoll({ type: "damage", label: `${a.name || "Attacco"}: danni`, formula: v.damage })}
                    className="min-h-12 rounded-xl bg-surface px-2 text-center ring-1 ring-border active:scale-95 disabled:opacity-50"
                  >
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                      Danni{a.damageType ? ` · ${a.damageType}` : ""}
                    </span>
                    <span className="font-display text-lg font-bold">{v.damage}</span>
                  </button>
                </div>
                {mastery || a.notes ? (
                  <p className="mt-1.5 text-xs text-text-muted">
                    {mastery ? <span className="font-semibold text-gold">Maestria: {mastery.label}. </span> : null}
                    {a.notes}
                  </p>
                ) : null}
              </div>
            );
          }
          return (
            <div key={a.id} className="space-y-2 rounded-2xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <div className="flex gap-2">
                <TextField ariaLabel="Nome" value={a.name} onCommit={(x) => void set(a.id, "name", x)} />
                <SmallButton tone="danger" ariaLabel="Rimuovi" onClick={() => void ops([{ op: "remove", list: "attacks", id: a.id }])}>
                  <Trash2 />
                </SmallButton>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Labeled label="Caratteristica">
                  <select value={a.ability} onChange={(e) => void set(a.id, "ability", e.target.value)} className={selectCls}>
                    {ABILITIES.map((x) => (
                      <option key={x} value={x}>
                        {ABILITY_LABEL[x].short}
                      </option>
                    ))}
                  </select>
                </Labeled>
                <Labeled label="Bonus colpire">
                  <NumberField value={a.toHitBonus} min={-20} max={20} onCommit={(x) => void set(a.id, "toHitBonus", x ?? 0)} />
                </Labeled>
                <label className="flex items-end gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={a.proficient} onChange={(e) => void set(a.id, "proficient", e.target.checked)} className="size-5" />
                  Competente
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Labeled label="Dadi danno">
                  <TextField value={a.damage} maxLength={60} onCommit={(x) => void set(a.id, "damage", x.replace(/\s+/g, ""))} placeholder="1d8" />
                </Labeled>
                <Labeled label="Bonus danni">
                  <NumberField value={a.damageBonus} min={-20} max={20} onCommit={(x) => void set(a.id, "damageBonus", x ?? 0)} />
                </Labeled>
                <Labeled label="Tipo">
                  <select value={a.damageType} onChange={(e) => void set(a.id, "damageType", e.target.value)} className={selectCls}>
                    <option value="">—</option>
                    {DAMAGE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </Labeled>
              </div>
              {!validFormula(a.damage) ? <p className="text-xs text-danger">Formula non valida: usa ad es. 1d8 o 2d6+1d4.</p> : null}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={a.addAbilityToDamage}
                  onChange={(e) => void set(a.id, "addAbilityToDamage", e.target.checked)}
                  className="size-5"
                />
                Modificatore di caratteristica ai danni
              </label>
              <div className="grid grid-cols-3 gap-2">
                <Labeled label="Tipo">
                  <select value={a.kind} onChange={(e) => void set(a.id, "kind", e.target.value)} className={selectCls}>
                    <option value="melee">Mischia</option>
                    <option value="ranged">Distanza</option>
                  </select>
                </Labeled>
                {a.kind === "melee" ? (
                  <Labeled label="Portata (m)">
                    <NumberField decimal value={a.reach ?? 1.5} min={0} max={100} onCommit={(x) => void set(a.id, "reach", x ?? 1.5)} />
                  </Labeled>
                ) : (
                  <>
                    <Labeled label="Gittata (m)">
                      <NumberField
                        decimal
                        nullable
                        value={a.rangeNormal}
                        min={0}
                        max={10000}
                        placeholder="24"
                        onCommit={(x) => void set(a.id, "rangeNormal", x)}
                      />
                    </Labeled>
                    <Labeled label="Lunga (m)">
                      <NumberField
                        decimal
                        nullable
                        value={a.rangeLong}
                        min={0}
                        max={10000}
                        placeholder="96"
                        onCommit={(x) => void set(a.id, "rangeLong", x)}
                      />
                    </Labeled>
                  </>
                )}
              </div>
              {a.kind === "ranged" && a.rangeNormal == null && !a.area ? (
                <p className="text-xs text-danger">Imposta la gittata per poter attaccare in combattimento.</p>
              ) : null}
              <AreaFields
                area={a.area}
                kind="attack"
                set={(field, value) => void ops([{ op: "set", path: ["attacks", a.id, "area", field], value }])}
                toggle={(on) => void set(a.id, "area", on ? { dc: "ability", save: "dex", damage: a.damage || "2d6", damageType: a.damageType } : null)}
              />
              <Labeled label="Maestria">
                <select value={a.mastery ?? ""} onChange={(e) => void set(a.id, "mastery", e.target.value || null)} className={selectCls}>
                  <option value="">—</option>
                  {WEAPON_MASTERIES.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </Labeled>
              <TextField value={a.notes} maxLength={500} onCommit={(x) => void set(a.id, "notes", x)} placeholder="Note (proprietà, effetti…)" />
            </div>
          );
        })}
      </div>
    </div>
  );
}
