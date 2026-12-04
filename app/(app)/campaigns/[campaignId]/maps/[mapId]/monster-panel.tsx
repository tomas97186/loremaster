"use client";

// Azioni del mostro (Fase G): elenco delle voci del blocco con usi, Multiattacco
// e strumenti per attaccare (anteprima → Applica), TS/colpo sicuro/cura su
// bersagli scelti, aree (con lo strumento area già esistente) e "Usa".

import { useMemo, useState } from "react";
import { Check, Crosshair, Dices, Flame, Minus, Plus, RotateCcw, Sparkles, Swords, X, Zap } from "lucide-react";
import type { DmCombatant } from "@/lib/combat/types";
import {
  ACTION_GROUP_LABEL,
  attackLabel,
  damageLabel,
  resolveMove,

  usesLeft,
  type ActionGroup,
  type MonsterKit,
  type MonsterMove,
  type MonsterSpellInfo,
  type Usage,
} from "@/lib/combat/monster";
import { AREA_SHAPE_LABEL } from "@/lib/combat/area";
import type { DamageMultiplier } from "@/lib/combat/rules";
import { ABILITY_LABEL, conditionLabel, type Condition } from "@/lib/rules/dnd5e";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { FREE_RANGE, type DmAreaDraft } from "./area-panel";
import {
  dmApplyMonsterAttack,
  dmMonsterEffect,
  dmRollMonsterAttack,
  dmSetMonsterUses,
  dmUseMonsterAction,
  type StrikePreview,
} from "../monster-actions";

type Result = { ok: true; data?: unknown } | { ok: false; error: string };
type Run = <T extends Result>(task: () => Promise<T>) => Promise<T | null>;

const MULTS: DamageMultiplier[] = [1, 0.5, 2, 0];
const MULT_LABEL: Record<DamageMultiplier, string> = { 1: "×1", 0.5: "½", 2: "×2", 0: "0" };
const GROUPS: ActionGroup[] = ["action", "bonus", "reaction", "legendary"];

/** Cosa si sta usando: voce del blocco (o incantesimo) e, per le voci con più incantesimi, quale. */
interface Pick {
  via: string;
  spell: string | null;
}

export function MonsterActions({
  campaignId,
  combatId,
  c,
  combatants,
  spells,
  defaultTargets,
  onTurn,
  busy,
  run,
  setNotes,
  setAreaDraft,
}: {
  campaignId: string;
  combatId: string;
  c: DmCombatant & { monster: MonsterKit };
  combatants: DmCombatant[];
  spells: Record<string, MonsterSpellInfo>;
  /** Bersagli spuntati nell'ordine d'iniziativa (precompilano gli strumenti). */
  defaultTargets: string[];
  /** È il suo turno (altrimenti si propongono prima reazioni e leggendarie). */
  onTurn: boolean;
  busy: boolean;
  run: Run;
  setNotes: (n: string[]) => void;
  setAreaDraft: (d: DmAreaDraft | null) => void;
}) {
  const kit = c.monster;
  const [open, setOpen] = useState<Pick | null>(null);
  const [castChoice, setCastChoice] = useState<Record<string, string>>({});
  // Guida del Multiattacco: passi fatti in questo turno (il componente si rimonta a ogni turno).
  const [done, setDone] = useState<boolean[]>(() => kit.multiattack?.steps.map(() => false) ?? []);

  const markStep = (via: string) =>
    setDone((d) => {
      const steps = kit.multiattack?.steps ?? [];
      const i = steps.findIndex((s, j) => !d[j] && s.keys.includes(via));
      if (i < 0) return d;
      const next = [...d];
      next[i] = true;
      return next;
    });

  const used = (key: string | null) => (key ? (c.action_uses[key] ?? 0) : 0);

  function start(pick: Pick) {
    const r = resolveMove(kit, pick.via, pick.spell, spells);
    if (!r) return;
    const { move } = r;
    if (move.kind === "area") {
      setOpen(null);
      setAreaDraft({
        casterId: c.id,
        name: move.name,
        shape: move.area.shape,
        size: move.area.size,
        width: move.area.width,
        range: move.area.fromSelf ? 0 : FREE_RANGE,
        save: move.area.save,
        dc: move.area.dc,
        damage: move.area.damage,
        damageType: move.area.damageType,
        onSave: move.area.onSave,
        aim: null,
        fixed: false,
        exclude: [],
        via: pick.via,
        spell: pick.spell,
        condition: move.area.condition,
      });
      return;
    }
    if (move.kind === "none") {
      void run(() => dmUseMonsterAction(campaignId, c.id, pick)).then((res) => res?.ok && markStep(pick.via));
      return;
    }
    setOpen(open && open.via === pick.via && open.spell === pick.spell ? null : pick);
  }

  const entriesBy = (g: ActionGroup) => kit.entries.filter((e) => e.group === g);
  const order = onTurn ? GROUPS : (["reaction", "legendary", "action", "bonus"] as ActionGroup[]);
  const sc = kit.spellcasting;

  const tool = (pick: Pick) => {
    if (!open || open.via !== pick.via || open.spell !== pick.spell) return null;
    const r = resolveMove(kit, pick.via, pick.spell, spells);
    if (!r) return null;
    const props = { campaignId, combatId, caster: c, combatants, defaultTargets, busy, run, onClose: () => setOpen(null) };
    if (r.move.kind === "attack") {
      return (
        <AttackTool
          {...props}
          pick={pick}
          move={r.move}
          onApplied={(notes) => {
            setOpen(null);
            markStep(pick.via);
            if (notes.length) setNotes(notes);
          }}
        />
      );
    }
    if (r.move.kind === "save" || r.move.kind === "auto" || r.move.kind === "heal") {
      return (
        <EffectTool
          {...props}
          pick={pick}
          move={r.move}
          onDone={() => {
            setOpen(null);
            markStep(pick.via);
          }}
        />
      );
    }
    return null;
  };

  return (
    <div className="mt-2 space-y-2 text-sm">
      {kit.legendaryUses ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-2/60 px-2 py-1">
          <span className="text-xs font-medium">Azioni leggendarie</span>
          <span className="flex items-center gap-1">
            {Array.from({ length: kit.legendaryUses }, (_, i) => (
              <span key={i} className={cn("size-2.5 rounded-full", i < kit.legendaryUses - c.legendary_used ? "bg-gold" : "bg-surface-3")} />
            ))}
            <span className="ml-1 text-xs tabular-nums text-text-muted">
              {Math.max(0, kit.legendaryUses - c.legendary_used)}/{kit.legendaryUses}
            </span>
            <SmallBtn label="Una in meno" disabled={busy || c.legendary_used >= kit.legendaryUses} onClick={() => void run(() => dmSetMonsterUses(campaignId, c.id, { legendaryUsed: c.legendary_used + 1 }))}>
              <Minus size={12} />
            </SmallBtn>
            <SmallBtn label="Una in più" disabled={busy || c.legendary_used === 0} onClick={() => void run(() => dmSetMonsterUses(campaignId, c.id, { legendaryUsed: c.legendary_used - 1 }))}>
              <Plus size={12} />
            </SmallBtn>
          </span>
        </div>
      ) : null}

      {kit.multiattack && onTurn ? (
        <div className="rounded-lg border border-border px-2 py-1.5" title={kit.multiattack.text}>
          <p className="mb-1 text-xs font-medium">Multiattacco</p>
          {kit.multiattack.steps.length ? (
            <div className="flex flex-wrap gap-1">
              {kit.multiattack.steps.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={done[i]}
                  onClick={() => {
                    if (!done[i] && s.keys.length === 1 && !busy) start({ via: s.keys[0], spell: null });
                    else setDone((d) => d.map((v, j) => (j === i ? !v : v)));
                  }}
                  title={done[i] ? "Fatto (clic per annullare)" : s.keys.length === 1 ? "Clic per usarlo" : "Clic per segnarlo fatto"}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1",
                    done[i] ? "bg-success/15 text-success ring-success/40 line-through" : "text-text ring-border-strong",
                  )}
                >
                  {done[i] ? <Check size={11} /> : null}
                  {s.label}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-text-muted">{kit.multiattack.text}</p>
          )}
        </div>
      ) : null}

      {order.map((g) => {
        const list = entriesBy(g);
        const spellsHere = sc && sc.group === g ? sc.spells : [];
        if (list.length === 0 && spellsHere.length === 0) return null;
        return (
          <div key={g}>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">{ACTION_GROUP_LABEL[g]}</p>
            <ul className="space-y-1">
              {list.map((e) => {
                const choice = e.casts.length > 1 ? (castChoice[e.key] ?? e.casts[0].name) : (e.casts[0]?.name ?? null);
                const pick = { via: e.key, spell: choice };
                const r = resolveMove(kit, e.key, choice, spells);
                return (
                  <li key={e.key}>
                    <ActionRow
                      name={e.name}
                      desc={e.desc}
                      usage={e.usage}
                      used={used(e.usage ? e.key : null)}
                      move={r?.move ?? null}
                      busy={busy}
                      onUse={() => start(pick)}
                      onRestore={() => void run(() => dmSetMonsterUses(campaignId, c.id, { key: e.key, used: Math.max(0, used(e.key) - 1) }))}
                      extra={
                        e.casts.length > 1 ? (
                          <select
                            aria-label="Incantesimo"
                            value={choice ?? ""}
                            onChange={(ev) => setCastChoice((s) => ({ ...s, [e.key]: ev.target.value }))}
                            className="h-6 max-w-[9rem] rounded border border-border bg-surface px-1 text-[11px]"
                          >
                            {e.casts.map((cs) => (
                              <option key={cs.name} value={cs.name}>
                                {spells[cs.name.toLowerCase()]?.name || cs.name}
                              </option>
                            ))}
                          </select>
                        ) : null
                      }
                    />
                    {tool(pick)}
                  </li>
                );
              })}
            </ul>
            {spellsHere.length && sc ? (
              <div className="mt-1.5">
                <p className="mb-1 text-[11px] text-text-muted">
                  <Sparkles size={11} className="mr-1 inline" />
                  Incantesimi · CD {sc.dc} · {sc.toHit >= 0 ? "+" : ""}
                  {sc.toHit} per colpire
                </p>
                <ul className="space-y-1">
                  {spellsHere.map((s) => {
                    const pick = { via: s.key, spell: null };
                    const r = resolveMove(kit, s.key, null, spells);
                    const info = spells[s.name.toLowerCase()];
                    return (
                      <li key={s.key}>
                        <ActionRow
                          name={`${info?.name || s.name}${s.level ? ` (${s.level}°)` : ""}`}
                          desc={info ? `${info.nameEn} · ${info.level === 0 ? "trucchetto" : `${info.level}° livello`}${info.concentration ? " · concentrazione" : ""}` : "Non trovato nel compendio: solo registro."}
                          usage={s.usage}
                          used={used(s.usage ? s.key : null)}
                          move={r?.move ?? null}
                          busy={busy}
                          onUse={() => start(pick)}
                          onRestore={() => void run(() => dmSetMonsterUses(campaignId, c.id, { key: s.key, used: Math.max(0, used(s.key) - 1) }))}
                          atWill={!s.usage}
                        />
                        {tool(pick)}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function SmallBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-5 place-items-center rounded text-text-muted hover:bg-surface-3 hover:text-text disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function usageText(usage: Usage, used: number) {
  const left = usesLeft(usage, used) ?? 0;
  if (usage.kind === "recharge") return left ? "carica" : `da ricaricare (${usage.min}–6)`;
  return `${left}/${usage.max}`;
}

function moveSummary(move: MonsterMove | null): { label: string; icon: React.ReactNode; button: string } {
  if (!move || move.kind === "none") return { label: "", icon: <Zap />, button: "Usa" };
  if (move.kind === "attack") {
    const strikes = move.strikes > 1 ? `${move.strikes} raggi · ` : "";
    return { label: `${strikes}${attackLabel(move.spec)} · ${damageLabel(move.spec.damage) || "nessun danno"}`, icon: <Swords />, button: "Attacca" };
  }
  if (move.kind === "area") {
    const a = move.area;
    return {
      label: `${AREA_SHAPE_LABEL[a.shape]} ${String(a.size).replace(".", ",")} m · TS ${ABILITY_LABEL[a.save].short} CD ${a.dc} · ${a.damage}${a.damageType ? ` ${a.damageType}` : ""}`,
      icon: <Flame />,
      button: "Area",
    };
  }
  if (move.kind === "heal") return { label: `Cura ${move.unit}${move.count > 1 ? ` · fino a ${move.count} bersagli` : ""}`, icon: <Plus />, button: "Cura" };
  if (move.kind === "auto") return { label: `${move.count} dardi · ${move.unit}${move.damageType ? ` ${move.damageType}` : ""}`, icon: <Crosshair />, button: "Lancia" };
  return {
    label: `TS ${ABILITY_LABEL[move.save].short} CD ${move.dc}${move.unit ? ` · ${move.unit}${move.damageType ? ` ${move.damageType}` : ""}` : ""}${move.condition ? ` · ${conditionLabel(move.condition)}` : ""}`,
    icon: <Crosshair />,
    button: "TS",
  };
}

function ActionRow({
  name,
  desc,
  usage,
  used,
  move,
  busy,
  onUse,
  onRestore,
  extra,
  atWill,
}: {
  name: string;
  desc: string;
  usage: Usage | null;
  used: number;
  move: MonsterMove | null;
  busy: boolean;
  onUse: () => void;
  onRestore: () => void;
  extra?: React.ReactNode;
  atWill?: boolean;
}) {
  const sum = moveSummary(move);
  const empty = usage ? usesLeft(usage, used) === 0 : false;
  return (
    <div className={cn("rounded-lg border border-border px-2 py-1", empty && "opacity-60")}>
      <div className="flex items-center gap-1.5">
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer list-none truncate text-[13px] font-medium" title="Mostra il testo">
            {name}
          </summary>
          <p className="mt-1 whitespace-pre-line text-[11px] leading-snug text-text-muted">{desc}</p>
        </details>
        {usage ? (
          <button
            type="button"
            disabled={busy || used === 0}
            onClick={onRestore}
            title={used ? "Ripristina un uso" : "Disponibile"}
            className={cn(
              "inline-flex shrink-0 items-center gap-0.5 rounded px-1 text-[10px] font-semibold",
              empty ? "bg-danger/15 text-danger" : "bg-surface-3 text-text-muted",
            )}
          >
            {used ? <RotateCcw size={10} /> : null}
            {usageText(usage, used)}
          </button>
        ) : atWill ? (
          <span className="shrink-0 text-[10px] text-text-muted">a volontà</span>
        ) : null}
        {extra}
        <Button type="button" size="sm" variant="secondary" className="h-7 shrink-0 px-2 text-xs" disabled={busy || empty} onClick={onUse}>
          {sum.icon} {sum.button}
        </Button>
      </div>
      {sum.label ? <p className="truncate text-[11px] text-text-muted">{sum.label}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// attacco: bersagli → Tira → anteprima modificabile → Applica
// ---------------------------------------------------------------------------

interface ToolProps {
  campaignId: string;
  combatId: string;
  caster: DmCombatant;
  combatants: DmCombatant[];
  defaultTargets: string[];
  busy: boolean;
  run: Run;
  onClose: () => void;
  pick: Pick;
}

interface StrikeEdit {
  hit: boolean;
  parts: { mult: DamageMultiplier; amount: string }[];
  condition: boolean;
}

function targetOptions(caster: DmCombatant, combatants: DmCombatant[], allowSelf = false) {
  return combatants.filter((x) => !x.defeated && (allowSelf || x.id !== caster.id));
}

function AttackTool({
  campaignId,
  combatId,
  caster,
  combatants,
  defaultTargets,
  busy,
  run,
  onClose,
  pick,
  move,
  onApplied,
}: ToolProps & { move: Extract<MonsterMove, { kind: "attack" }>; onApplied: (notes: string[]) => void }) {
  const options = targetOptions(caster, combatants);
  const firstTarget =
    defaultTargets.find((id) => options.some((o) => o.id === id)) ??
    options.find((o) => o.kind === "pc")?.id ??
    options[0]?.id ??
    "";
  const n = Math.max(1, move.strikes);
  const [targets, setTargets] = useState<string[]>(() => Array.from({ length: n }, (_, i) => defaultTargets[i] ?? firstTarget));
  const [mode, setMode] = useState<"normal" | "advantage" | "disadvantage">("normal");
  const [pub, setPub] = useState(false);
  const [preview, setPreview] = useState<StrikePreview[] | null>(null);
  const [edits, setEdits] = useState<StrikeEdit[]>([]);
  const byId = useMemo(() => new Map(combatants.map((x) => [x.id, x])), [combatants]);

  async function doRoll() {
    const res = await run(() => dmRollMonsterAttack(campaignId, combatId, { attackerId: caster.id, ...pick, targets, mode, publicRoll: pub }));
    if (res?.ok && res.data) {
      setPreview(res.data.strikes);
      setEdits(
        res.data.strikes.map((s) => ({
          hit: s.suggested ?? true,
          parts: s.parts.map((p) => ({ mult: p.multiplier, amount: String(Math.floor(p.total * p.multiplier)) })),
          condition: !!s.condition,
        })),
      );
    }
  }

  async function apply() {
    if (!preview) return;
    const res = await run(() =>
      dmApplyMonsterAttack(campaignId, combatId, {
        attackerId: caster.id,
        ...pick,
        strikes: preview.map((s, i) => ({
          targetId: s.targetId,
          hit: edits[i].hit,
          critical: s.critical,
          mode: s.mode,
          toHitTotal: s.toHit.total,
          toHitNatural: s.toHit.natural,
          toHitFormula: s.toHit.formula,
          parts: s.parts.map((p, j) => ({ amount: Math.max(0, Math.floor(Number(edits[i].parts[j].amount) || 0)), type: p.type, formula: p.formula })),
          condition: edits[i].hit && edits[i].condition && s.condition ? (s.condition as Condition) : null,
        })),
      }),
    );
    if (res?.ok) onApplied(res.data?.notes ?? []);
  }

  const setEdit = (i: number, patch: Partial<StrikeEdit>) => setEdits((e) => e.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="mt-1 space-y-2 rounded-xl border-2 border-gold/60 bg-gold/5 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm font-semibold">
          {caster.name}: {move.name}
        </p>
        <SmallBtn label="Chiudi" onClick={onClose}>
          <X size={14} />
        </SmallBtn>
      </div>

      {!preview ? (
        <>
          {targets.map((t, i) => (
            <label key={i} className="flex items-center gap-2 text-xs text-text-muted">
              <span className="w-14 shrink-0">{n > 1 ? `Raggio ${i + 1}` : "Bersaglio"}</span>
              <Select value={t} onChange={(e) => setTargets((ts) => ts.map((x, j) => (j === i ? e.target.value : x)))} className="min-h-8 py-1 text-sm">
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.kind === "pc" ? " (PG)" : ""}
                    {o.ac != null ? ` · CA ${o.ac}` : ""}
                  </option>
                ))}
              </Select>
            </label>
          ))}
          <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Modalità">
            {(
              [
                ["normal", "Normale"],
                ["advantage", "Vantaggio"],
                ["disadvantage", "Svantaggio"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={cn("rounded-full px-2 py-0.5 text-[11px] ring-1", mode === m ? "bg-accent text-on-accent ring-accent" : "text-text-muted ring-border")}
              >
                {label}
              </button>
            ))}
            <label className="ml-auto flex items-center gap-1 text-[11px] text-text-muted" title="Il tiro per colpire compare anche sul proiettore">
              <input type="checkbox" checked={pub} onChange={(e) => setPub(e.target.checked)} /> tira in pubblico
            </label>
          </div>
          <Button type="button" size="sm" className="w-full" disabled={busy || targets.some((t) => !t)} onClick={() => void doRoll()}>
            <Dices /> Tira
          </Button>
        </>
      ) : (
        <>
          {preview.map((s, i) => {
            const target = byId.get(s.targetId);
            const e = edits[i];
            const total = e.parts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
            return (
              <div key={i} className="rounded-lg bg-surface-2/70 p-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">
                    {n > 1 ? `${i + 1}. ` : ""}
                    {target?.name ?? "?"}
                  </p>
                  {s.critical ? <span className="shrink-0 rounded bg-danger px-1 text-[10px] font-bold uppercase text-white">Critico</span> : null}
                </div>
                {s.rangeNote ? <p className="text-[11px] text-gold">{s.rangeNote}</p> : null}
                <div className="mt-1 flex items-center gap-2 text-xs">
                  <span>
                    <span className="font-mono text-base font-bold">{s.toHit.total}</span>
                    <span className="text-text-muted"> (d20: {s.toHit.natural ?? "?"}) contro CA {s.ac ?? "?"}</span>
                  </span>
                  <span className="ml-auto flex rounded-md border border-border p-0.5" role="radiogroup" aria-label="Esito">
                    {[true, false].map((h) => (
                      <button
                        key={String(h)}
                        type="button"
                        role="radio"
                        aria-checked={e.hit === h}
                        onClick={() => setEdit(i, { hit: h })}
                        className={cn("rounded px-1.5 text-[11px] font-semibold", e.hit === h ? (h ? "bg-success text-white" : "bg-danger text-white") : "text-text-muted")}
                      >
                        {h ? "Colpisce" : "Manca"}
                      </button>
                    ))}
                  </span>
                </div>
                {e.hit ? (
                  <ul className="mt-1 space-y-1">
                    {s.parts.map((p, j) => (
                      <li key={j} className="flex items-center gap-1.5 text-xs">
                        <span className="min-w-0 flex-1 truncate text-text-muted">
                          {p.total} ({p.formula}) {p.type}
                        </span>
                        <select
                          aria-label="Difese"
                          value={e.parts[j].mult}
                          onChange={(ev) => {
                            const m = Number(ev.target.value) as DamageMultiplier;
                            setEdit(i, { parts: e.parts.map((x, k) => (k === j ? { mult: m, amount: String(Math.floor(p.total * m)) } : x)) });
                          }}
                          className="h-6 rounded border border-border bg-surface px-0.5 text-[11px]"
                        >
                          {MULTS.map((m) => (
                            <option key={m} value={m}>
                              {MULT_LABEL[m]}
                            </option>
                          ))}
                        </select>
                        <input
                          inputMode="numeric"
                          aria-label="Danni"
                          value={e.parts[j].amount}
                          onChange={(ev) => setEdit(i, { parts: e.parts.map((x, k) => (k === j ? { ...x, amount: ev.target.value.replace(/\D/g, "").slice(0, 4) } : x)) })}
                          className="h-6 w-12 rounded border border-border bg-surface text-center font-mono"
                        />
                      </li>
                    ))}
                    {s.condition ? (
                      <li>
                        <label className="flex items-center gap-1.5 text-xs">
                          <input type="checkbox" checked={e.condition} onChange={(ev) => setEdit(i, { condition: ev.target.checked })} />
                          Applica «{conditionLabel(s.condition)}»
                        </label>
                      </li>
                    ) : null}
                    <li className="text-right text-xs">
                      Totale <span className="font-mono font-bold">{total}</span>
                    </li>
                  </ul>
                ) : null}
              </div>
            );
          })}
          <div className="flex gap-2">
            <Button type="button" size="sm" className="flex-1" disabled={busy} onClick={() => void apply()}>
              <Check /> Applica
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setPreview(null)} title="Cambia bersagli o ritira">
              <RotateCcw /> Ritira
            </Button>
          </div>
          <p className="text-[11px] text-text-muted">Se un giocatore reagisce (es. Scudo), cambia l&apos;esito prima di applicare.</p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// TS, colpo sicuro e cura: bersagli → Lancia (poi conferma nel riquadro delle aree)
// ---------------------------------------------------------------------------

function EffectTool({
  campaignId,
  combatId,
  caster,
  combatants,
  defaultTargets,
  busy,
  run,
  onClose,
  pick,
  move,
  onDone,
}: ToolProps & { move: Extract<MonsterMove, { kind: "save" | "auto" | "heal" }>; onDone: () => void }) {
  const heal = move.kind === "heal";
  const auto = move.kind === "auto";
  const options = targetOptions(caster, combatants, heal);
  const max = Math.max(1, move.count);
  const [picked, setPicked] = useState<Record<string, number>>(() => {
    const start = defaultTargets.filter((id) => options.some((o) => o.id === id));
    if (auto) {
      const first = start[0] ?? options.find((o) => o.kind === "pc")?.id;
      return first ? { [first]: max } : {};
    }
    return Object.fromEntries(start.slice(0, max).map((id) => [id, 1]));
  });
  const assigned = Object.values(picked).reduce((s, v) => s + v, 0);
  const valid = auto ? assigned === max : assigned >= 1 && assigned <= max;

  const toggle = (id: string) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[id]) delete next[id];
      else next[id] = 1;
      return next;
    });
  const bump = (id: string, d: number) =>
    setPicked((p) => {
      const v = Math.max(0, (p[id] ?? 0) + d);
      const next = { ...p };
      if (v === 0) delete next[id];
      else next[id] = v;
      return next;
    });

  async function cast() {
    const res = await run(() =>
      dmMonsterEffect(campaignId, combatId, {
        casterId: caster.id,
        ...pick,
        targets: Object.entries(picked).map(([id, hits]) => ({ id, hits })),
      }),
    );
    if (res?.ok) onDone();
  }

  return (
    <div className={cn("mt-1 space-y-2 rounded-xl border-2 p-2.5", heal ? "border-success/60 bg-success/5" : "border-gold/60 bg-gold/5")}>
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-sm font-semibold">
          {caster.name}: {move.name}
        </p>
        <SmallBtn label="Chiudi" onClick={onClose}>
          <X size={14} />
        </SmallBtn>
      </div>
      <p className="text-[11px] text-text-muted">
        {auto
          ? `Distribuisci ${max} dardi (${assigned}/${max}).`
          : `${heal ? "Alleati da curare" : "Bersagli"}: fino a ${max} (${assigned} scelti).`}
        {move.range ? ` Distanza massima ${String(move.range).replace(".", ",")} m.` : ""}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const v = picked[o.id] ?? 0;
          return auto ? (
            <span key={o.id} className={cn("inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-xs", v ? "border-danger/40 bg-danger/10" : "border-border")}>
              <span className="max-w-[8rem] truncate">{o.name}</span>
              <SmallBtn label="Un dardo in meno" disabled={!v} onClick={() => bump(o.id, -1)}>
                <Minus size={11} />
              </SmallBtn>
              <span className="w-3 text-center font-mono">{v}</span>
              <SmallBtn label="Un dardo in più" disabled={assigned >= max} onClick={() => bump(o.id, 1)}>
                <Plus size={11} />
              </SmallBtn>
            </span>
          ) : (
            <button
              key={o.id}
              type="button"
              aria-pressed={!!v}
              disabled={!v && assigned >= max}
              onClick={() => toggle(o.id)}
              className={cn(
                "inline-flex h-7 max-w-[12rem] items-center gap-1 rounded-lg border px-2 text-xs font-semibold disabled:opacity-40",
                v ? (o.kind === "pc" ? "border-info/40 bg-info/10 text-info" : "border-danger/40 bg-danger/10 text-danger") : "border-border text-text-muted",
              )}
            >
              {v ? <Check size={12} className="shrink-0" /> : null}
              <span className="truncate">{o.name}</span>
            </button>
          );
        })}
      </div>
      <Button type="button" size="sm" className="w-full" disabled={busy || !valid} onClick={() => void cast()}>
        <Crosshair /> {heal ? "Cura" : "Lancia"}
      </Button>
      <p className="text-[11px] text-text-muted">
        {heal
          ? "Le cure si confermano nel riquadro «da confermare»."
          : "I PG tirano il TS dal telefono; mostri e NPC subito. Poi applichi dal riquadro «da confermare»."}
      </p>
    </div>
  );
}

/** Il mostro ha azioni utilizzabili (blocco con voci leggibili). */
export function hasMonsterActions(c: DmCombatant): c is DmCombatant & { monster: MonsterKit } {
  return !!c.monster && (c.monster.entries.length > 0 || !!c.monster.spellcasting);
}

