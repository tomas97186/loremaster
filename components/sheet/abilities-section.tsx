"use client";

import { ABILITIES, ABILITY_LABEL, formatModifier, type Ability, type ProficiencyLevel, type Skill } from "@/lib/rules/dnd5e";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { NumberField, SectionTitle, TextField } from "./fields";
import { Labeled } from "./summary-section";

const PROF_CYCLE: ProficiencyLevel[] = [0, 1, 2, 0.5];
const PROF_LABEL: Record<string, string> = { "0": "Nessuna", "0.5": "Mezza", "1": "Competente", "2": "Maestria" };

export function AbilitiesSection() {
  return (
    <div>
      <AbilityScores />
      <Saves />
      <Skills />
      <Proficiencies />
    </div>
  );
}

function AbilityScores() {
  const { ch, comp, editing, ops, requestRoll } = useSheet();
  return (
    <div>
      <SectionTitle>Caratteristiche</SectionTitle>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {ABILITIES.map((a) =>
          editing ? (
            <div key={a} className="rounded-2xl bg-surface-2/60 p-2 ring-1 ring-border">
              <p className="text-center text-[11px] font-bold tracking-wide text-text-muted">{ABILITY_LABEL[a].short}</p>
              <p className="text-center font-display text-xl font-bold">
                {comp.scores[a]} <span className="text-sm text-text-muted">{formatModifier(comp.modifiers[a])}</span>
              </p>
              <Labeled label="Base" center>
                <NumberField
                  ariaLabel={`${ABILITY_LABEL[a].long} base`}
                  value={ch.sheet.abilities[a]}
                  min={1}
                  max={30}
                  onCommit={(v) => v != null && void ops([{ op: "set", path: ["abilities", a], value: v }])}
                />
              </Labeled>
              <Labeled label="Altri bonus" center>
                <NumberField
                  ariaLabel={`${ABILITY_LABEL[a].long} altri bonus`}
                  value={ch.sheet.otherBonus[a]}
                  min={-10}
                  max={10}
                  onCommit={(v) => void ops([{ op: "set", path: ["otherBonus", a], value: v ?? 0 }])}
                />
              </Labeled>
              {ch.sheet.backgroundBonus[a] ? (
                <p className="mt-1 text-center text-[10px] text-text-muted">+{ch.sheet.backgroundBonus[a]} background</p>
              ) : null}
            </div>
          ) : (
            <button
              key={a}
              type="button"
              onClick={() => requestRoll({ type: "d20", label: `Prova di ${ABILITY_LABEL[a].long}`, modifier: comp.modifiers[a] - comp.d20Penalty })}
              className="rounded-2xl bg-surface-2/60 px-1 py-2 text-center ring-1 ring-border transition-transform active:scale-95"
            >
              <p className="text-[11px] font-bold tracking-wide text-text-muted">{ABILITY_LABEL[a].short}</p>
              <p className="font-display text-2xl font-bold leading-tight">{formatModifier(comp.modifiers[a])}</p>
              <p className="text-xs text-text-muted">{comp.scores[a]}</p>
            </button>
          ),
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-muted">
        <span>
          Competenza <strong className="text-text">{formatModifier(comp.proficiencyBonus)}</strong>
        </span>
        <span>
          Percezione passiva <strong className="text-text">{comp.passivePerception}</strong>
        </span>
      </div>
      {editing ? (
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Labeled label="Bonus iniziativa extra">
            <NumberField
              value={ch.sheet.initiativeBonus}
              min={-20}
              max={20}
              onCommit={(v) => void ops([{ op: "set", path: ["initiativeBonus"], value: v ?? 0 }])}
            />
          </Labeled>
          <OverrideField label="Iniziativa (a mano)" field="initiative" />
          <OverrideField label="Competenza (a mano)" field="proficiencyBonus" />
          <OverrideField label="Perc. passiva (a mano)" field="passivePerception" />
        </div>
      ) : null}
    </div>
  );
}

function OverrideField({ label, field }: { label: string; field: "initiative" | "proficiencyBonus" | "passivePerception" | "spellSaveDc" | "spellAttack" }) {
  const { ch, ops } = useSheet();
  return (
    <Labeled label={label}>
      <NumberField
        nullable
        placeholder="auto"
        value={ch.sheet.overrides[field]}
        min={-99}
        max={99}
        onCommit={(v) => void ops([{ op: "set", path: ["overrides", field], value: v }])}
      />
    </Labeled>
  );
}

export { OverrideField };

function Saves() {
  const { ch, comp, editing, ops, requestRoll } = useSheet();
  const toggle = (a: Ability) => {
    const has = ch.sheet.proficiencies.saves.includes(a);
    void ops([
      {
        op: "set",
        path: ["proficiencies", "saves"],
        value: has ? ch.sheet.proficiencies.saves.filter((x) => x !== a) : [...ch.sheet.proficiencies.saves, a],
      },
    ]);
  };
  return (
    <div>
      <SectionTitle>Tiri salvezza</SectionTitle>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {ABILITIES.map((a) => {
          const s = comp.saves[a];
          return (
            <div key={a} className="flex items-center gap-1.5 rounded-xl bg-surface-2/60 ring-1 ring-border">
              <button
                type="button"
                aria-label={s.proficient ? "Competente" : "Non competente"}
                aria-pressed={s.proficient}
                disabled={!editing}
                onClick={() => toggle(a)}
                className="flex size-10 shrink-0 items-center justify-center"
              >
                <ProfDot level={s.proficient ? 1 : 0} />
              </button>
              <button
                type="button"
                disabled={editing}
                onClick={() => requestRoll({ type: "d20", label: `Tiro salvezza su ${ABILITY_LABEL[a].long}`, modifier: s.modifier })}
                className="flex min-h-10 flex-1 items-center justify-between gap-2 pr-3 text-left text-sm"
              >
                <span>{ABILITY_LABEL[a].long}</span>
                {editing ? null : <span className={cn("font-mono font-semibold", s.overridden && "text-info")}>{formatModifier(s.modifier)}</span>}
              </button>
              {editing ? (
                <NumberField
                  nullable
                  placeholder={formatModifier(s.modifier)}
                  ariaLabel={`Tiro salvezza ${ABILITY_LABEL[a].long} a mano`}
                  value={ch.sheet.overrides.saves[a] ?? null}
                  min={-99}
                  max={99}
                  onCommit={(v) => {
                    const path = ["overrides", "saves", a];
                    void ops([v == null ? { op: "unset", path } : { op: "set", path, value: v }]);
                  }}
                  className="mr-1 h-8 w-14"
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Skills() {
  const { ch, comp, editing, ops, requestRoll } = useSheet();
  const cycle = (key: Skill, current: ProficiencyLevel) => {
    const next = PROF_CYCLE[(PROF_CYCLE.indexOf(current) + 1) % PROF_CYCLE.length];
    const path = ["proficiencies", "skills", key];
    void ops([next === 0 ? { op: "unset", path } : { op: "set", path, value: next }]);
  };
  return (
    <div>
      <SectionTitle>Abilità</SectionTitle>
      {editing ? (
        <p className="mb-2 text-xs text-text-muted">Tocca il pallino per cambiare: nessuna → competente → maestria → mezza competenza.</p>
      ) : null}
      <div className="grid gap-1.5 sm:grid-cols-2">
        {comp.skills.map((s) => (
          <div key={s.key} className="flex items-center rounded-xl bg-surface-2/60 ring-1 ring-border">
            <button
              type="button"
              disabled={!editing}
              aria-label={PROF_LABEL[String(s.proficiency)]}
              title={PROF_LABEL[String(s.proficiency)]}
              onClick={() => cycle(s.key, s.proficiency)}
              className="flex size-10 shrink-0 items-center justify-center"
            >
              <ProfDot level={s.proficiency} />
            </button>
            <button
              type="button"
              disabled={editing}
              onClick={() => requestRoll({ type: "d20", label: s.label, modifier: s.modifier })}
              className="flex min-h-10 flex-1 items-center justify-between gap-2 pr-3 text-left text-sm"
            >
              <span>
                {s.label} <span className="text-[10px] font-semibold text-text-muted">{ABILITY_LABEL[s.ability].short}</span>
              </span>
              {editing ? null : <span className={cn("font-mono font-semibold", s.overridden && "text-info")}>{formatModifier(s.modifier)}</span>}
            </button>
            {editing ? (
              <NumberField
                nullable
                placeholder={formatModifier(s.modifier)}
                ariaLabel={`${s.label} a mano`}
                value={ch.sheet.overrides.skills[s.key] ?? null}
                min={-99}
                max={99}
                onCommit={(v) => {
                  const path = ["overrides", "skills", s.key];
                  void ops([v == null ? { op: "unset", path } : { op: "set", path, value: v }]);
                }}
                className="mr-1 h-8 w-14"
              />
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function ProfDot({ level }: { level: ProficiencyLevel }) {
  if (level === 2) {
    return (
      <span className="relative flex size-4 items-center justify-center rounded-full bg-accent ring-2 ring-accent/30">
        <span className="size-1.5 rounded-full bg-on-accent" />
      </span>
    );
  }
  if (level === 0.5) return <span className="size-4 rounded-full bg-[linear-gradient(90deg,var(--color-accent)_50%,transparent_50%)] ring-2 ring-accent/50" />;
  return <span className={cn("size-4 rounded-full ring-2", level === 1 ? "bg-accent ring-accent/30" : "ring-border-strong")} />;
}

function Proficiencies() {
  const { ch, editing, ops } = useSheet();
  const p = ch.sheet.proficiencies;
  const rows: { key: "weapons" | "armor" | "tools" | "languages"; label: string }[] = [
    { key: "armor", label: "Armature" },
    { key: "weapons", label: "Armi" },
    { key: "tools", label: "Strumenti" },
    { key: "languages", label: "Lingue" },
  ];
  const masteries = ch.sheet.weaponMasteries;
  if (!editing && rows.every((r) => !p[r.key]) && masteries.length === 0) return null;

  return (
    <div>
      <SectionTitle>Competenze</SectionTitle>
      <div className="space-y-2">
        {rows.map((r) =>
          editing ? (
            <Labeled key={r.key} label={r.label}>
              <TextField maxLength={500} value={p[r.key]} onCommit={(v) => void ops([{ op: "set", path: ["proficiencies", r.key], value: v }])} />
            </Labeled>
          ) : p[r.key] ? (
            <p key={r.key} className="text-sm">
              <span className="text-text-muted">{r.label}:</span> {p[r.key]}
            </p>
          ) : null,
        )}
        {editing ? (
          <Labeled label="Maestrie delle armi (separate da virgola)">
            <TextField
              maxLength={1000}
              value={masteries.join(", ")}
              onCommit={(v) =>
                void ops([
                  {
                    op: "set",
                    path: ["weaponMasteries"],
                    value: v
                      .split(",")
                      .map((x) => x.trim())
                      .filter(Boolean)
                      .slice(0, 20),
                  },
                ])
              }
            />
          </Labeled>
        ) : masteries.length ? (
          <p className="text-sm">
            <span className="text-text-muted">Maestrie:</span> {masteries.join(", ")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
