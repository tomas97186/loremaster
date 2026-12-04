"use client";

// Editor del blocco statistiche (controllato): ogni modifica produce un nuovo
// blocco completo, che il chiamante salva (autosave).

import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import {
  ABILITIES,
  ABILITY_LABEL,
  CREATURE_TYPES,
  CR_TABLE,
  SIZES,
  SKILLS,
  STATBLOCK_LISTS,
  STATBLOCK_LIST_LABEL,
  abilityModifier,
  computeStatblock,
  formatModifier,
  type Skill,
  type Statblock,
  type StatblockList,
} from "@/lib/rules/dnd5e";
import { parseFormula } from "@/lib/dice";
import { newId } from "@/lib/maps/id";
import { Input, Label, Select, Textarea } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** PF medi di una formula di dadi (es. "2d6+2" → 9). */
export function averageOfFormula(formula: string): number | null {
  try {
    const f = parseFormula(formula);
    let total = 0;
    for (const t of f.terms) {
      if (t.type === "const") total += t.sign * t.value;
      else total += t.sign * ((t.count * (t.sides + 1)) / 2);
    }
    return Math.max(1, Math.floor(total));
  } catch {
    return null;
  }
}

export function StatblockEditor({ value: sb, onChange }: { value: Statblock; onChange: (next: Statblock) => void }) {
  const c = computeStatblock(sb);
  const set = (patch: Partial<Statblock>) => onChange({ ...sb, ...patch });
  const knownType = CREATURE_TYPES.some((t) => t.key === sb.type);

  return (
    <div className="space-y-6">
      <Group title="Identità">
        <div className="grid gap-3 sm:grid-cols-4">
          <Cell label="Taglia">
            <Select value={sb.size} onChange={(e) => set({ size: e.target.value as Statblock["size"] })}>
              {SIZES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Cell>
          <Cell label="Tipo">
            <Select
              value={knownType ? sb.type : sb.type ? "__other" : ""}
              onChange={(e) => set({ type: e.target.value === "__other" ? "Altro" : e.target.value })}
            >
              <option value="">—</option>
              {CREATURE_TYPES.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
              <option value="__other">Altro…</option>
            </Select>
            {!knownType && sb.type ? (
              <Input className="mt-1.5" value={sb.type} maxLength={60} onChange={(e) => set({ type: e.target.value })} />
            ) : null}
          </Cell>
          <Cell label="Etichetta (es. goblinoide)">
            <Input value={sb.tags} maxLength={80} onChange={(e) => set({ tags: e.target.value })} />
          </Cell>
          <Cell label="Allineamento">
            <Input value={sb.alignment} maxLength={60} onChange={(e) => set({ alignment: e.target.value })} />
          </Cell>
        </div>
      </Group>

      <Group title="Difesa e movimento">
        <div className="grid gap-3 sm:grid-cols-4">
          <Cell label="CA">
            <Num value={sb.ac} min={0} max={40} onChange={(v) => set({ ac: v ?? 10 })} />
          </Cell>
          <Cell label="Nota CA (es. armatura di cuoio)">
            <Input value={sb.acNote} maxLength={120} onChange={(e) => set({ acNote: e.target.value })} />
          </Cell>
          <Cell label="PF medi">
            <Num value={sb.hp.average} min={0} max={9999} onChange={(v) => set({ hp: { ...sb.hp, average: v ?? 1 } })} />
          </Cell>
          <Cell label="Formula PF">
            <div className="flex gap-1.5">
              <Input
                value={sb.hp.formula}
                maxLength={60}
                placeholder="2d6+2"
                onChange={(e) => {
                  const formula = e.target.value;
                  const avg = averageOfFormula(formula);
                  // Se la media era quella della formula precedente, la si aggiorna insieme.
                  const prevAvg = averageOfFormula(sb.hp.formula);
                  set({ hp: { formula, average: avg != null && (prevAvg == null || prevAvg === sb.hp.average) ? avg : sb.hp.average } });
                }}
              />
            </div>
          </Cell>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
          {(["walk", "fly", "swim", "climb", "burrow"] as const).map((k) => (
            <Cell key={k} label={`${{ walk: "Velocità", fly: "Volare", swim: "Nuotare", climb: "Scalare", burrow: "Scavare" }[k]} (ft)`}>
              <Num value={sb.speed[k]} min={0} max={1000} step={5} onChange={(v) => set({ speed: { ...sb.speed, [k]: v ?? 0 } })} />
            </Cell>
          ))}
          <Cell label="Iniziativa">
            <Num
              value={sb.initiative}
              allowEmpty
              placeholder={formatModifier(c.modifiers.dex)}
              min={-20}
              max={40}
              onChange={(v) => set({ initiative: v })}
            />
          </Cell>
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm text-text-muted">
          <input type="checkbox" checked={sb.speed.hover} onChange={(e) => set({ speed: { ...sb.speed, hover: e.target.checked } })} />
          Fluttuare (non cade se a terra in volo)
        </label>
        <p className="mt-1 text-xs text-text-muted">Distanze in piedi come nella SRD (5 ft = 1 casella); si mostrano nella scala della campagna.</p>
      </Group>

      <Group title="Caratteristiche e tiri salvezza">
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {ABILITIES.map((a) => (
            <div key={a} className="rounded-xl border border-border bg-surface-2/50 p-2 text-center">
              <div className="text-xs font-bold text-text-muted">{ABILITY_LABEL[a].short}</div>
              <Num
                className="mt-1 text-center"
                value={sb.abilities[a]}
                min={1}
                max={30}
                onChange={(v) => set({ abilities: { ...sb.abilities, [a]: v ?? 10 } })}
              />
              <div className="mt-1 text-xs text-text-muted">mod {formatModifier(c.modifiers[a])}</div>
              <label className="mt-1.5 block text-[11px] text-text-muted">TS</label>
              <Num
                className="text-center"
                value={sb.saves[a] ?? null}
                allowEmpty
                placeholder={formatModifier(c.modifiers[a])}
                min={-20}
                max={40}
                onChange={(v) => {
                  const saves = { ...sb.saves };
                  if (v == null) delete saves[a];
                  else saves[a] = v;
                  set({ saves });
                }}
              />
              <button
                type="button"
                className="mt-1 text-[11px] text-accent hover:underline"
                onClick={() => {
                  const saves = { ...sb.saves };
                  if (saves[a] != null) delete saves[a];
                  else saves[a] = abilityModifier(sb.abilities[a]) + c.proficiencyBonus;
                  set({ saves });
                }}
              >
                {sb.saves[a] != null ? "togli" : "competente"}
              </button>
            </div>
          ))}
        </div>
      </Group>

      <Group title="Abilità">
        <SkillsEditor sb={sb} pb={c.proficiencyBonus} onChange={(skills) => set({ skills })} />
      </Group>

      <Group title="Difese, sensi e linguaggi">
        <div className="grid gap-3 sm:grid-cols-2">
          <Cell label="Vulnerabilità">
            <Input value={sb.vulnerabilities} maxLength={300} onChange={(e) => set({ vulnerabilities: e.target.value })} />
          </Cell>
          <Cell label="Resistenze">
            <Input value={sb.resistances} maxLength={300} onChange={(e) => set({ resistances: e.target.value })} />
          </Cell>
          <Cell label="Immunità ai danni">
            <Input value={sb.immunities} maxLength={300} onChange={(e) => set({ immunities: e.target.value })} />
          </Cell>
          <Cell label="Immunità alle condizioni">
            <Input
              value={sb.conditionImmunities}
              maxLength={300}
              onChange={(e) => set({ conditionImmunities: e.target.value })}
            />
          </Cell>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(["darkvision", "blindsight", "tremorsense", "truesight"] as const).map((k) => (
            <Cell
              key={k}
              label={`${{ darkvision: "Scurovisione", blindsight: "Vista cieca", tremorsense: "Perc. tellurica", truesight: "Vista pura" }[k]} (ft)`}
            >
              <Num value={sb.senses[k]} min={0} max={10000} step={5} onChange={(v) => set({ senses: { ...sb.senses, [k]: v ?? 0 } })} />
            </Cell>
          ))}
          <Cell label="Percezione passiva">
            <Num
              value={sb.passivePerception}
              allowEmpty
              placeholder={String(c.passivePerception)}
              min={0}
              max={60}
              onChange={(v) => set({ passivePerception: v })}
            />
          </Cell>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_8rem]">
          <Cell label="Altri sensi">
            <Input value={sb.senses.other} maxLength={200} onChange={(e) => set({ senses: { ...sb.senses, other: e.target.value } })} />
          </Cell>
          <Cell label="Linguaggi">
            <Input value={sb.languages} maxLength={300} onChange={(e) => set({ languages: e.target.value })} />
          </Cell>
          <Cell label="Telepatia (ft)">
            <Num value={sb.telepathy} min={0} max={10000} step={5} onChange={(v) => set({ telepathy: v ?? 0 })} />
          </Cell>
        </div>
      </Group>

      <Group title="Grado di sfida">
        <div className="grid gap-3 sm:grid-cols-3">
          <Cell label="GS">
            <Select value={sb.cr} onChange={(e) => set({ cr: e.target.value as Statblock["cr"] })}>
              {CR_TABLE.map((r) => (
                <option key={r.cr} value={r.cr}>
                  {r.cr} ({r.xp.toLocaleString("it-IT")} PE)
                </option>
              ))}
            </Select>
          </Cell>
          <Cell label="PE (se diversi dal GS)">
            <Num
              value={sb.xpOverride}
              allowEmpty
              placeholder={String(c.xp)}
              min={0}
              max={1_000_000}
              onChange={(v) => set({ xpOverride: v })}
            />
          </Cell>
          <div className="self-end pb-2 text-sm text-text-muted">Bonus di competenza {formatModifier(c.proficiencyBonus)}</div>
        </div>
      </Group>

      {STATBLOCK_LISTS.map((list) => (
        <Group key={list} title={STATBLOCK_LIST_LABEL[list]}>
          {list === "legendaryActions" ? (
            <div className="mb-3 grid gap-3 sm:grid-cols-[8rem_1fr]">
              <Cell label="Usi per round">
                <Num value={sb.legendaryUses} min={0} max={10} onChange={(v) => set({ legendaryUses: v ?? 0 })} />
              </Cell>
              <Cell label="Nota (es. 4 nella tana)">
                <Input value={sb.legendaryNote} maxLength={300} onChange={(e) => set({ legendaryNote: e.target.value })} />
              </Cell>
            </div>
          ) : null}
          <EntriesEditor list={list} sb={sb} onChange={(entries) => set({ [list]: entries } as Partial<Statblock>)} />
        </Group>
      ))}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
      <h3 className="mb-3 font-display text-sm font-semibold uppercase tracking-wide text-text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

/** Campo numerico intero che accetta stati intermedi ("-", vuoto). */
function Num({
  value,
  onChange,
  min,
  max,
  step = 1,
  allowEmpty,
  placeholder,
  className,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  min: number;
  max: number;
  step?: number;
  allowEmpty?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    if (value !== (text.trim() === "" ? null : Number(text))) setText(value == null ? "" : String(value));
  }
  return (
    <Input
      inputMode="numeric"
      className={cn("min-h-9 py-1.5", className)}
      value={text}
      placeholder={placeholder}
      step={step}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9-]/g, "");
        setText(t);
        if (t.trim() === "") {
          if (allowEmpty) onChange(null);
          return;
        }
        const n = Number(t);
        if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
    />
  );
}

function SkillsEditor({ sb, pb, onChange }: { sb: Statblock; pb: number; onChange: (skills: Statblock["skills"]) => void }) {
  const present = SKILLS.filter((s) => sb.skills[s.key] != null);
  const missing = SKILLS.filter((s) => sb.skills[s.key] == null);
  return (
    <div>
      {present.length ? (
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          {present.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm">
                {s.label} <span className="text-xs text-text-muted">({ABILITY_LABEL[s.ability].short})</span>
              </span>
              <div className="w-20">
                <Num
                  value={sb.skills[s.key] ?? 0}
                  min={-20}
                  max={40}
                  onChange={(v) => onChange({ ...sb.skills, [s.key]: v ?? 0 })}
                />
              </div>
              <button
                type="button"
                aria-label={`Togli ${s.label}`}
                className="rounded-md p-1 text-text-muted hover:bg-surface-2 hover:text-danger"
                onClick={() => {
                  const next = { ...sb.skills };
                  delete next[s.key];
                  onChange(next);
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mb-3 text-sm text-text-muted">Nessuna abilità indicata: le prove usano il modificatore.</p>
      )}
      {missing.length ? (
        <Select
          className="max-w-xs"
          value=""
          onChange={(e) => {
            const key = e.target.value as Skill;
            const s = SKILLS.find((x) => x.key === key);
            if (!s) return;
            onChange({ ...sb.skills, [key]: abilityModifier(sb.abilities[s.ability]) + pb });
          }}
        >
          <option value="">+ Aggiungi abilità (competente)…</option>
          {missing.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </Select>
      ) : null}
    </div>
  );
}

const PLACEHOLDER: Record<StatblockList, { name: string; desc: string }> = {
  traits: { name: "Tattiche di branco", desc: "Il mostro ha vantaggio ai tiri per colpire contro una creatura se…" },
  actions: { name: "Scimitarra", desc: "Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Slashing damage." },
  bonusActions: { name: "Fuga agile", desc: "Il mostro effettua l'azione Disimpegno o Nascondersi." },
  reactions: { name: "Parata", desc: "Trigger: … Response: …" },
  legendaryActions: { name: "Attacco", desc: "Il mostro effettua un attacco." },
};

function EntriesEditor({
  list,
  sb,
  onChange,
}: {
  list: StatblockList;
  sb: Statblock;
  onChange: (entries: Statblock[StatblockList]) => void;
}) {
  const entries = sb[list];
  const update = (id: string, patch: Partial<{ name: string; desc: string }>) =>
    onChange(entries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...entries];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-3">
      {entries.map((e, i) => (
        <div key={e.id} className="rounded-xl border border-border bg-surface-2/40 p-3">
          <div className="flex gap-2">
            <Input
              className="min-h-9 flex-1 py-1.5 font-semibold"
              value={e.name}
              maxLength={160}
              placeholder={PLACEHOLDER[list].name}
              onChange={(ev) => update(e.id, { name: ev.target.value })}
            />
            <IconBtn label="Su" onClick={() => move(i, -1)} disabled={i === 0}>
              <ArrowUp size={15} />
            </IconBtn>
            <IconBtn label="Giù" onClick={() => move(i, 1)} disabled={i === entries.length - 1}>
              <ArrowDown size={15} />
            </IconBtn>
            <IconBtn label="Elimina" onClick={() => onChange(entries.filter((x) => x.id !== e.id))}>
              <Trash2 size={15} />
            </IconBtn>
          </div>
          <Textarea
            className="mt-2 min-h-20 text-[13px]"
            value={e.desc}
            maxLength={10_000}
            placeholder={PLACEHOLDER[list].desc}
            onChange={(ev) => update(e.id, { desc: ev.target.value })}
          />
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => onChange([...entries, { id: newId(), name: "", desc: "" }])}
      >
        <Plus /> Aggiungi
      </Button>
      {list === "actions" && entries.length === 0 ? (
        <p className="text-xs text-text-muted">
          Nel testo, &quot;+4&quot; dopo &quot;Attack Roll:&quot; o prima di &quot;to hit&quot;/&quot;per colpire&quot; e le formule come
          &quot;5 (1d6 + 2)&quot; diventano tiri cliccabili.
        </p>
      ) : null}
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-3 hover:text-text disabled:opacity-30"
    >
      {children}
    </button>
  );
}
