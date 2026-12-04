"use client";

import { useState } from "react";
import { Bed, Coffee, Plus, Skull, Sparkle, Trash2 } from "lucide-react";
import {
  ABILITIES,
  ABILITY_LABEL,
  CASTER_LABEL,
  CLASSES,
  CONDITIONS,
  classInfo,
  formatModifier,
  type ClassEntry,
  type SheetOp,
} from "@/lib/rules/dnd5e";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { Empty, NumberField, Pips, SectionTitle, SmallButton, Stepper, TextField } from "./fields";
import { SheetDialog } from "./roll-dialog";

export function SummarySection() {
  return (
    <div>
      <IdentityBlock />
      <StatusBlock />
      <HitDiceAndRests />
      <ResourcesBlock />
      <FeatsBlock />
    </div>
  );
}

function IdentityBlock() {
  const { ch, comp, editing, ops } = useSheet();
  const s = ch.sheet;
  if (!editing) {
    return (
      <div className="rounded-2xl bg-surface-2/60 p-3 ring-1 ring-border">
        <p className="text-sm text-text">
          {[s.species || null, s.background.name ? `background ${s.background.name}` : null].filter(Boolean).join(" · ") ||
            "Specie e background non indicati"}
        </p>
        <p className="mt-0.5 text-sm text-text-muted">
          {s.classes.length
            ? s.classes.map((c) => `${c.name}${c.subclass ? ` (${c.subclass})` : ""} ${c.level}`).join(" / ")
            : "Nessuna classe"}
          {" · "}
          liv. {comp.totalLevel} · competenza {formatModifier(comp.proficiencyBonus)}
        </p>
        {s.background.originFeat ? (
          <p className="mt-0.5 text-xs text-text-muted">Talento d&apos;origine: {s.background.originFeat}</p>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      <SectionTitle>Specie e background</SectionTitle>
      <div className="grid gap-2 sm:grid-cols-3">
        <Labeled label="Specie">
          <TextField value={s.species} onCommit={(v) => ops([{ op: "set", path: ["species"], value: v }])} placeholder="Es. Elfo" />
        </Labeled>
        <Labeled label="Background">
          <TextField
            value={s.background.name}
            onCommit={(v) => ops([{ op: "set", path: ["background", "name"], value: v }])}
            placeholder="Es. Accolito"
          />
        </Labeled>
        <Labeled label="Talento d'origine">
          <TextField
            value={s.background.originFeat}
            onCommit={(v) => ops([{ op: "set", path: ["background", "originFeat"], value: v }])}
            placeholder="Es. Iniziato alla magia"
          />
        </Labeled>
      </div>
      <p className="mb-1 mt-3 text-xs font-medium text-text-muted">Aumenti delle caratteristiche dal background (2024: +2/+1 o +1/+1/+1)</p>
      <div className="grid grid-cols-6 gap-1.5">
        {ABILITIES.map((a) => (
          <Labeled key={a} label={ABILITY_LABEL[a].short} center>
            <NumberField
              ariaLabel={`Aumento ${ABILITY_LABEL[a].long}`}
              value={s.backgroundBonus[a]}
              min={0}
              max={3}
              onCommit={(v) => ops([{ op: "set", path: ["backgroundBonus", a], value: v ?? 0 }])}
            />
          </Labeled>
        ))}
      </div>

      <SectionTitle
        action={
          <SmallButton onClick={() => ops([{ op: "add", list: "classes", value: { name: "", level: 1 } }])}>
            <Plus /> Classe
          </SmallButton>
        }
      >
        Classi · liv. {comp.totalLevel}
      </SectionTitle>
      {s.classes.length === 0 ? <Empty>Aggiungi almeno una classe.</Empty> : null}
      <div className="space-y-2">
        {s.classes.map((c) => (
          <ClassEditor key={c.id} entry={c} />
        ))}
      </div>
    </div>
  );
}

function ClassEditor({ entry }: { entry: ClassEntry }) {
  const { ops, ch } = useSheet();
  const set = (field: keyof ClassEntry, value: unknown) => ops([{ op: "set", path: ["classes", entry.id, field], value }]);

  const pickSrd = (key: string) => {
    const info = classInfo(key);
    if (!info) return set("key", null);
    const o: SheetOp[] = [
      { op: "set", path: ["classes", entry.id, "key"], value: info.key },
      { op: "set", path: ["classes", entry.id, "name"], value: info.label },
      { op: "set", path: ["classes", entry.id, "hitDie"], value: info.hitDie },
      { op: "set", path: ["classes", entry.id, "caster"], value: info.caster },
      { op: "set", path: ["classes", entry.id, "spellAbility"], value: info.spellAbility },
    ];
    // Prima classe: i suoi tiri salvezza (nel multiclasse 2024 non si aggiungono).
    if (ch.sheet.classes[0]?.id === entry.id && ch.sheet.proficiencies.saves.length === 0) {
      o.push({ op: "set", path: ["proficiencies", "saves"], value: [...info.saves] });
    }
    void ops(o);
  };

  return (
    <div className="rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
      <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-end gap-2">
        <Labeled label="Classe">
          <select
            value={entry.key ?? ""}
            onChange={(e) => pickSrd(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
          >
            <option value="">Homebrew…</option>
            {CLASSES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Livello" center>
          <NumberField ariaLabel="Livello" value={entry.level} min={1} max={20} onCommit={(v) => v != null && void set("level", v)} />
        </Labeled>
        <SmallButton tone="danger" ariaLabel="Rimuovi classe" onClick={() => void ops([{ op: "remove", list: "classes", id: entry.id }])}>
          <Trash2 />
        </SmallButton>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {entry.key ? null : (
          <Labeled label="Nome">
            <TextField value={entry.name} onCommit={(v) => void set("name", v)} />
          </Labeled>
        )}
        <Labeled label="Sottoclasse">
          <TextField value={entry.subclass} onCommit={(v) => void set("subclass", v)} />
        </Labeled>
        <Labeled label="Dado vita">
          <select
            value={entry.hitDie}
            onChange={(e) => void set("hitDie", Number(e.target.value))}
            className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
          >
            {[6, 8, 10, 12].map((d) => (
              <option key={d} value={d}>
                d{d}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Incantatore">
          <select
            value={entry.caster}
            onChange={(e) => void set("caster", e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
          >
            {Object.entries(CASTER_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Labeled>
        {entry.caster !== "none" ? (
          <Labeled label="Caratt. incantesimi">
            <select
              value={entry.spellAbility ?? ""}
              onChange={(e) => void set("spellAbility", e.target.value || null)}
              className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
            >
              <option value="">—</option>
              {ABILITIES.map((a) => (
                <option key={a} value={a}>
                  {ABILITY_LABEL[a].long}
                </option>
              ))}
            </select>
          </Labeled>
        ) : null}
      </div>
    </div>
  );
}

function StatusBlock() {
  const { ch, comp, stats, editing, deathSave } = useSheet();
  const [manualDs, setManualDs] = useState(false);
  const toggleCondition = (key: string) => {
    const has = ch.conditions.includes(key);
    void stats({ conditions: (has ? ch.conditions.filter((c) => c !== key) : [...ch.conditions, key]) });
  };
  const [showAll, setShowAll] = useState(false);
  const shown = showAll || editing ? CONDITIONS : CONDITIONS.filter((c) => ch.conditions.includes(c.key));

  return (
    <div>
      {ch.hp_current === 0 && !comp.dead ? (
        <div className="mt-4 rounded-2xl border border-danger/40 bg-danger/10 p-3">
          <p className="flex items-center gap-2 font-display font-semibold text-danger">
            <Skull size={16} /> A terra: tiri salvezza contro la morte
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="flex items-center gap-2">
              Successi <Dots n={ch.death_saves.successes} tone="bg-success" />
            </span>
            <span className="flex items-center gap-2">
              Fallimenti <Dots n={ch.death_saves.failures} tone="bg-danger" />
            </span>
          </div>
          {ch.death_saves.failures >= 3 ? (
            <p className="mt-2 text-sm font-semibold text-danger">Morto.</p>
          ) : ch.death_saves.successes >= 3 ? (
            <p className="mt-2 text-sm font-semibold text-success">Stabile.</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <SmallButton tone="accent" onClick={() => void deathSave(null)}>
                Tira contro la morte
              </SmallButton>
              <SmallButton onClick={() => setManualDs(true)}>Ho tirato…</SmallButton>
            </div>
          )}
          {editing || ch.death_saves.failures >= 3 || ch.death_saves.successes >= 3 ? (
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-text-muted">
              <span className="flex items-center gap-2">
                Successi
                <Stepper value={ch.death_saves.successes} max={3} onChange={(v) => void stats({ death_saves: { ...ch.death_saves, successes: v } })} />
              </span>
              <span className="flex items-center gap-2">
                Fallimenti
                <Stepper value={ch.death_saves.failures} max={3} onChange={(v) => void stats({ death_saves: { ...ch.death_saves, failures: v } })} />
              </span>
            </div>
          ) : null}
          {manualDs ? <ManualD20Dialog title="Tiro contro la morte" onClose={() => setManualDs(false)} onValue={(v) => void deathSave(v)} /> : null}
        </div>
      ) : null}

      <SectionTitle>Stato</SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void stats({ heroic_inspiration: !ch.heroic_inspiration })}
          className={cn(
            "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium ring-1",
            ch.heroic_inspiration ? "bg-gold-soft text-gold ring-gold/40" : "bg-surface-2 text-text-muted ring-border",
          )}
        >
          <Sparkle size={15} /> Ispirazione eroica
        </button>
        <span className="inline-flex min-h-9 items-center gap-2 rounded-full bg-surface-2 py-0.5 pl-3 pr-1 text-sm ring-1 ring-border">
          Indebolimento
          <Stepper value={ch.exhaustion} max={6} onChange={(v) => void stats({ exhaustion: v })} label="Indebolimento" />
        </span>
      </div>
      {ch.exhaustion > 0 ? (
        <p className="mt-1.5 text-xs text-danger">
          {comp.dead
            ? "Livello 6: il personaggio muore."
            : `−${comp.d20Penalty} ai tiri di d20 (già nei modificatori), velocità −${ch.exhaustion} ${ch.exhaustion === 1 ? "casella" : "caselle"}.`}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {shown.map((c) => {
          const on = ch.conditions.includes(c.key);
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => toggleCondition(c.key)}
              className={cn(
                "min-h-8 rounded-full px-2.5 text-xs font-medium ring-1",
                on ? "bg-accent-soft text-accent-strong ring-accent/40" : "bg-surface-2 text-text-muted ring-border",
              )}
            >
              {c.label}
            </button>
          );
        })}
        {!editing ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="min-h-8 rounded-full px-2.5 text-xs font-medium text-text-muted underline"
          >
            {showAll ? "Nascondi condizioni" : ch.conditions.length ? "Altre condizioni" : "Condizioni…"}
          </button>
        ) : null}
      </div>

      {editing ? (
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Labeled label="PF attuali" center>
            <NumberField value={ch.hp_current} min={0} max={9999} onCommit={(v) => v != null && void stats({ hp_current: v })} />
          </Labeled>
          <Labeled label="PF massimi" center>
            <NumberField value={ch.hp_max} min={0} max={9999} onCommit={(v) => v != null && void stats({ hp_max: v })} />
          </Labeled>
          <Labeled label="PF temporanei" center>
            <NumberField value={ch.hp_temp} min={0} max={9999} onCommit={(v) => v != null && void stats({ hp_temp: v })} />
          </Labeled>
        </div>
      ) : null}
    </div>
  );
}

function Dots({ n, tone }: { n: number; tone: string }) {
  return (
    <span className="flex gap-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn("size-3.5 rounded-full ring-1 ring-border-strong", i < n ? tone : "bg-transparent")} />
      ))}
    </span>
  );
}

export function ManualD20Dialog({
  title,
  onClose,
  onValue,
  sides = 20,
}: {
  title: string;
  onClose: () => void;
  onValue: (v: number) => void;
  sides?: number;
}) {
  const [v, setV] = useState("");
  const n = Math.trunc(Number(v));
  const ok = v !== "" && n >= 1 && n <= sides;
  return (
    <SheetDialog title={title} onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ok) return;
          onClose();
          onValue(n);
        }}
      >
        <input
          autoFocus
          inputMode="numeric"
          value={v}
          onChange={(e) => setV(e.target.value.replace(/[^0-9]/g, ""))}
          placeholder={`d${sides}`}
          aria-label={`Risultato del d${sides}`}
          className="h-14 w-full min-w-0 rounded-2xl border border-border bg-surface-2 px-4 text-center font-display text-3xl font-bold text-text focus:border-accent focus:outline-none"
        />
        <button type="submit" disabled={!ok} className="h-14 shrink-0 rounded-2xl bg-accent px-5 font-semibold text-on-accent disabled:opacity-40">
          Registra
        </button>
      </form>
    </SheetDialog>
  );
}

function HitDiceAndRests() {
  const { comp, hitDie, rest, ch } = useSheet();
  const [manualFor, setManualFor] = useState<{ classId: string; die: number } | null>(null);
  const [confirmLong, setConfirmLong] = useState(false);

  return (
    <div>
      <SectionTitle>Dadi vita e riposi</SectionTitle>
      {comp.hitDice.length === 0 ? <Empty>I dadi vita dipendono dalle classi.</Empty> : null}
      <div className="space-y-2">
        {comp.hitDice.map((h) => {
          const left = h.total - h.used;
          return (
            <div key={h.classId} className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">d{h.die}</span> {h.className}
                <span className="text-text-muted">
                  {" "}
                  · {left}/{h.total} rimasti
                </span>
              </span>
              <SmallButton disabled={left <= 0 || ch.hp_current >= ch.hp_max} onClick={() => void hitDie(h.classId, null)}>
                Spendi e tira
              </SmallButton>
              <SmallButton disabled={left <= 0 || ch.hp_current >= ch.hp_max} onClick={() => setManualFor({ classId: h.classId, die: h.die })}>
                Ho tirato…
              </SmallButton>
            </div>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <SmallButton onClick={() => void rest("short")} className="min-h-11">
          <Coffee /> Fine riposo breve
        </SmallButton>
        <SmallButton onClick={() => setConfirmLong(true)} className="min-h-11">
          <Bed /> Riposo lungo
        </SmallButton>
      </div>
      <p className="mt-1.5 text-xs text-text-muted">
        Riposo breve: spendi i dadi vita (tiro + COS {formatModifier(comp.modifiers.con)}), poi &quot;Fine riposo breve&quot; ripristina le
        risorse a riposo breve e gli slot del patto.
      </p>
      {manualFor ? (
        <ManualD20Dialog
          title={`Dado vita d${manualFor.die}`}
          sides={manualFor.die}
          onClose={() => setManualFor(null)}
          onValue={(v) => void hitDie(manualFor.classId, v)}
        />
      ) : null}
      {confirmLong ? (
        <SheetDialog title="Riposo lungo" onClose={() => setConfirmLong(false)}>
          <p className="text-sm text-text-muted">
            Recuperi tutti i PF, tutti i dadi vita, gli slot incantesimo e le risorse; l&apos;indebolimento scende di un livello e i PF
            temporanei svaniscono.
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <SmallButton onClick={() => setConfirmLong(false)}>Annulla</SmallButton>
            <SmallButton
              tone="accent"
              onClick={() => {
                setConfirmLong(false);
                void rest("long");
              }}
            >
              Completa il riposo
            </SmallButton>
          </div>
        </SheetDialog>
      ) : null}
    </div>
  );
}

function ResourcesBlock() {
  const { ch, editing, ops } = useSheet();
  const list = ch.sheet.resources;
  if (!editing && list.length === 0) return null;
  const set = (id: string, field: string, value: unknown) => ops([{ op: "set", path: ["resources", id, field], value }]);

  return (
    <div>
      <SectionTitle
        action={
          editing ? (
            <SmallButton onClick={() => ops([{ op: "add", list: "resources", value: { name: "Nuova risorsa", max: 1 } }])}>
              <Plus /> Risorsa
            </SmallButton>
          ) : null
        }
      >
        Risorse
      </SectionTitle>
      {list.length === 0 ? <Empty>Es. Ispirazione bardica, Ki, Incanalare divinità.</Empty> : null}
      <div className="space-y-2">
        {list.map((r) =>
          editing ? (
            <div key={r.id} className="grid grid-cols-[minmax(0,1fr)_4rem_7rem_auto] items-end gap-2">
              <Labeled label="Nome">
                <TextField value={r.name} onCommit={(v) => void set(r.id, "name", v)} />
              </Labeled>
              <Labeled label="Usi" center>
                <NumberField value={r.max} min={0} max={99} onCommit={(v) => v != null && void set(r.id, "max", v)} />
              </Labeled>
              <Labeled label="Si ricarica">
                <select
                  value={r.recharge}
                  onChange={(e) => void set(r.id, "recharge", e.target.value)}
                  className="h-10 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
                >
                  <option value="short">Riposo breve</option>
                  <option value="long">Riposo lungo</option>
                  <option value="none">Mai</option>
                </select>
              </Labeled>
              <SmallButton tone="danger" ariaLabel="Rimuovi" onClick={() => void ops([{ op: "remove", list: "resources", id: r.id }])}>
                <Trash2 />
              </SmallButton>
            </div>
          ) : (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <span className="text-sm">
                <span className="font-medium">{r.name}</span>
                <span className="text-xs text-text-muted">
                  {" "}
                  · {r.recharge === "short" ? "riposo breve" : r.recharge === "long" ? "riposo lungo" : "non si ricarica"}
                </span>
              </span>
              <Pips max={r.max} used={Math.min(r.used, r.max)} label={r.name} tone="gold" onChange={(u) => void set(r.id, "used", u)} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function FeatsBlock() {
  const { ch, editing, ops } = useSheet();
  const list = ch.sheet.feats;
  if (!editing && list.length === 0) return null;
  return (
    <div>
      <SectionTitle
        action={
          editing ? (
            <SmallButton onClick={() => ops([{ op: "add", list: "feats", value: { name: "Nuovo talento" } }])}>
              <Plus /> Talento
            </SmallButton>
          ) : null
        }
      >
        Talenti
      </SectionTitle>
      <div className="space-y-2">
        {list.map((f) =>
          editing ? (
            <div key={f.id} className="rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <div className="flex gap-2">
                <TextField value={f.name} onCommit={(v) => void ops([{ op: "set", path: ["feats", f.id, "name"], value: v }])} />
                <SmallButton tone="danger" ariaLabel="Rimuovi" onClick={() => void ops([{ op: "remove", list: "feats", id: f.id }])}>
                  <Trash2 />
                </SmallButton>
              </div>
              <TextField
                multiline
                rows={2}
                maxLength={20000}
                className="mt-2"
                value={f.description}
                placeholder="Effetto"
                onCommit={(v) => void ops([{ op: "set", path: ["feats", f.id, "description"], value: v }])}
              />
            </div>
          ) : (
            <details key={f.id} className="rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <summary className="cursor-pointer text-sm font-medium">{f.name}</summary>
              {f.description ? <p className="mt-1.5 whitespace-pre-wrap text-sm text-text-muted">{f.description}</p> : null}
            </details>
          ),
        )}
      </div>
    </div>
  );
}

export function Labeled({ label, children, center }: { label: string; children: React.ReactNode; center?: boolean }) {
  return (
    <label className="block min-w-0">
      <span className={cn("mb-1 block text-[11px] font-medium text-text-muted", center && "text-center")}>{label}</span>
      {children}
    </label>
  );
}
