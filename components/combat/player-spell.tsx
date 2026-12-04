"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Dices, Minus, Plus, Sparkles } from "lucide-react";
import type { MyCombatant, MySpellOption, PublicCombatState, PublicCombatant } from "@/lib/combat/types";
import type { PublicToken } from "@/lib/live/state";
import { cellMetres, checkRange, tokenDistanceCells, type AttackRange } from "@/lib/combat/attack";
import { SPELL_KIND_LABEL, allowsRepeats, checkDistribution, hitsFormula, spellCount, spellUnitFormula } from "@/lib/combat/spell";
import { criticalFormula, formatFormula, parseFormula, type RollMode } from "@/lib/dice";
import { ABILITY_LABEL, conditionLabel, formatModifier } from "@/lib/rules/dnd5e/core";
import { formatDistance } from "@/lib/maps/scale";
import { cn } from "@/lib/utils";
import { castSpell } from "@/app/play/combat-actions";
import type { AttackGrid } from "./player-attack";

type Notify = (message: string, tone?: "error" | "info") => void;

/** Solo i dadi della formula (per i dadi fisici): "2d4+3" → "2d4". */
function diceOnly(formula: string) {
  try {
    const p = parseFormula(formula);
    return formatFormula({ terms: p.terms.filter((t) => t.type === "dice") }) || null;
  } catch {
    return null;
  }
}

interface Candidate {
  c: PublicCombatant;
  metres: number;
  out: boolean;
  self: boolean;
}

export function spellRange(o: MySpellOption): AttackRange {
  return o.kind === "attack" && o.attackKind === "melee"
    ? { kind: "melee", reach: Math.max(1.5, o.range), rangeNormal: null, rangeLong: null }
    : { kind: "ranged", reach: null, rangeNormal: Math.max(1.5, o.range), rangeLong: null };
}

/** Sottotitolo nell'elenco: "Attacco +7 · 36 m · 2d6 fuoco ×3". */
export function spellSummary(o: MySpellOption) {
  const parts: string[] = [];
  if (o.kind === "attack") parts.push(`Attacco ${formatModifier(o.toHit)}`);
  else if (o.kind === "save") parts.push(`TS ${ABILITY_LABEL[o.save].short} CD ${o.dc}`);
  else parts.push(SPELL_KIND_LABEL[o.kind]);
  parts.push(o.range <= 1.5 ? "contatto" : formatDistance(o.range, "m"));
  if (o.damage) parts.push(`${o.damage}${o.damageType ? ` ${o.damageType}` : ""}${o.count > 1 ? ` ×${o.count}` : ""}`);
  if (o.condition) parts.push(conditionLabel(o.condition));
  return parts.join(" · ");
}

/**
 * Lancio di un incantesimo su bersagli scelti: slot, bersagli (raggi e dardi si
 * distribuiscono), modalità e dadi. L'esito lo decide il DM.
 */
export function SpellCast({
  campaignId,
  me,
  option: o,
  state,
  tokens,
  grid,
  notify,
  onSent,
}: {
  campaignId: string;
  me: MyCombatant;
  option: MySpellOption;
  state: PublicCombatState;
  tokens: PublicToken[];
  grid: AttackGrid;
  notify: Notify;
  onSent: () => void;
}) {
  const levels = useMemo(() => {
    if (!o.level) return [];
    const out: { level: number; left: number; pact: boolean }[] = [];
    for (const x of me.slots) if (x.level >= o.level && x.left > 0) out.push({ level: x.level, left: x.left, pact: false });
    if (me.pact && me.pact.level >= o.level && me.pact.left > 0 && !out.some((x) => x.level === me.pact!.level)) {
      out.push({ level: me.pact.level, left: me.pact.left, pact: true });
    }
    return out.sort((a, b) => a.level - b.level);
  }, [me.slots, me.pact, o.level]);
  const [slot, setSlot] = useState<number | null>(levels[0]?.level ?? null);
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<RollMode>("normal");
  const [physical, setPhysical] = useState(false);
  const [d20s, setD20s] = useState<string[]>([]);
  const [dmgs, setDmgs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const max = spellCount(o, slot);
  const unit = spellUnitFormula(o, slot);
  const repeats = allowsRepeats(o.kind);
  const myToken = tokens.find((t) => t.id === me.token_id) ?? null;
  const metresPerCell = cellMetres({ distance: grid.grid_distance, units: grid.grid_units });
  const range = spellRange(o);

  const candidates: Candidate[] = useMemo(() => {
    if (!myToken) return [];
    const byId = new Map(tokens.map((t) => [t.id, t]));
    const list: Candidate[] = [];
    for (const turn of state.order) {
      for (const c of turn.members) {
        if (c.defeated || !c.token_id) continue;
        const self = c.id === me.id;
        if (self && o.kind !== "heal") continue;
        const tok = byId.get(c.token_id);
        if (!tok) continue;
        const metres = self ? 0 : tokenDistanceCells(myToken, tok, grid.grid_size) * metresPerCell;
        list.push({ c, metres, self, out: !self && checkRange(range, metres) === "out" });
      }
    }
    // Cure: prima gli alleati; altrimenti prima i nemici.
    const order = (x: Candidate) => (o.kind === "heal" ? Number(!x.c.party) : Number(x.c.party));
    return list.sort((a, b) => Number(a.out) - Number(b.out) || order(a) - order(b) || a.metres - b.metres);
  }, [myToken, tokens, state.order, me.id, o.kind, grid.grid_size, metresPerCell, range]);

  const chosen = candidates.filter((x) => (picks[x.c.id] ?? 0) > 0);
  const list = chosen.map((x) => ({ id: x.c.id, count: picks[x.c.id] }));
  const assigned = list.reduce((s, p) => s + p.count, 0);
  const problem = list.length ? checkDistribution(o, slot, list) : null;
  const allies = chosen.filter((x) => x.c.party && !x.self && o.kind !== "heal");

  // Dadi fisici: attacco = un d20 e un danno per raggio; TS = una somma; colpo sicuro e cura = una per bersaglio.
  const rays = o.kind === "attack" ? chosen.flatMap((x) => Array.from({ length: picks[x.c.id] }, () => x.c.name)) : [];
  const dmgSlots =
    o.kind === "attack"
      ? rays.map((n) => ({ label: n, formula: unit }))
      : o.kind === "save"
        ? unit
          ? [{ label: "Danni", formula: unit }]
          : []
        : chosen.map((x) => ({ label: x.c.name, formula: hitsFormula(unit, picks[x.c.id]) }));
  const intOk = (v: string | undefined, lo: number, hi: number) => v != null && v !== "" && Number.isInteger(Number(v)) && Number(v) >= lo && Number(v) <= hi;
  const diceOk =
    !physical ||
    (dmgSlots.every((_, i) => intOk(dmgs[i], 0, 9999)) && (o.kind !== "attack" || rays.every((_, i) => intOk(d20s[i], 1, 20))));
  const ready = list.length > 0 && !problem && (!o.level || slot != null) && diceOk;

  function toggle(id: string) {
    setPicks((p) => {
      const next = { ...p };
      if (next[id]) delete next[id];
      else if (Object.keys(next).length < max) next[id] = 1;
      return next;
    });
  }
  function step(id: string, delta: number) {
    setPicks((p) => {
      const cur = p[id] ?? 0;
      const total = Object.values(p).reduce((s, n) => s + n, 0);
      const n = Math.max(0, Math.min(cur + delta, cur + (max - total)));
      const next = { ...p, [id]: n };
      if (n === 0) delete next[id];
      return next;
    });
  }

  async function send() {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const res = await castSpell(campaignId, me.id, {
        spellId: o.id,
        slotLevel: o.level ? slot : null,
        targets: list,
        mode,
        dice: physical ? { d20: o.kind === "attack" ? d20s.slice(0, rays.length).map(Number) : [], damage: dmgs.slice(0, dmgSlots.length).map(Number) } : null,
      });
      if (!res.ok) notify(res.error);
      else onSent();
    } catch {
      notify("Connessione persa: riprova.");
    } finally {
      setBusy(false);
    }
  }

  const unitWord = o.kind === "auto" ? "dardi" : o.kind === "attack" ? (max > 1 ? "raggi" : "attacco") : "bersagli";

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white/5 p-3 text-sm ring-1 ring-white/10">
        <p className="font-semibold">{SPELL_KIND_LABEL[o.kind]}</p>
        <p className="text-xs text-white/60">
          {o.kind === "attack" ? `Per colpire ${formatModifier(o.toHit)} · ` : ""}
          {o.kind === "save" ? `TS ${ABILITY_LABEL[o.save].long} CD ${o.dc} · ` : ""}
          {range.kind === "melee" || o.range <= 1.5 ? "contatto/mischia" : `gittata ${formatDistance(o.range, "m")}`}
          {unit ? ` · ${o.kind === "heal" ? "cura" : "danni"} ${unit}${o.damageType ? ` ${o.damageType}` : ""}` : ""}
          {o.kind === "auto" ? " per dardo" : o.kind === "attack" && max > 1 ? " per raggio" : ""}
          {o.kind === "save" && unit ? (o.onSave === "half" ? " · metà se riesce" : " · niente se riesce") : ""}
          {o.condition ? ` · ${conditionLabel(o.condition)}${o.kind === "attack" ? " se colpisce" : " se fallisce"}` : ""}
          {o.castTime === "bonus" ? " · Azione bonus" : ""}
          {o.concentration ? " · concentrazione" : ""}
        </p>
      </div>

      {levels.length ? (
        <div>
          <p className="mb-1 text-xs text-white/60">Slot</p>
          <div className="flex flex-wrap gap-1.5">
            {levels.map((l) => (
              <button
                key={`${l.level}-${l.pact}`}
                type="button"
                aria-pressed={slot === l.level}
                onClick={() => {
                  setSlot(l.level);
                  setPicks({});
                }}
                className={cn(
                  "h-9 rounded-lg px-3 text-sm font-medium ring-1",
                  slot === l.level ? "bg-white text-black ring-white" : "bg-white/10 text-white ring-white/20",
                )}
              >
                {l.level}° {l.pact ? "patto" : ""} <span className="text-xs opacity-60">({l.left})</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <p className="mb-1 flex items-center justify-between text-xs text-white/60">
          <span>{repeats ? `Distribuisci ${max} ${unitWord}` : `Fino a ${max} ${max === 1 ? "bersaglio" : "bersagli"}`}</span>
          <span className={cn("font-semibold", repeats && assigned === max ? "text-emerald-300" : "")}>
            {assigned}/{max}
          </span>
        </p>
        {!myToken ? (
          <p className="py-4 text-center text-sm text-white/60">La tua pedina non è sulla mappa.</p>
        ) : candidates.length === 0 ? (
          <p className="py-4 text-center text-sm text-white/60">Nessun bersaglio visibile.</p>
        ) : (
          <ul className="space-y-1.5">
            {candidates.map((x) => {
              const n = picks[x.c.id] ?? 0;
              return (
                <li
                  key={x.c.id}
                  className={cn(
                    "flex items-center gap-2 rounded-2xl px-3 py-2 ring-1",
                    n > 0 ? "bg-white/15 ring-white/40" : "bg-white/5 ring-white/10",
                    x.out && "opacity-40",
                  )}
                >
                  <button
                    type="button"
                    disabled={x.out}
                    onClick={() => (repeats ? step(x.c.id, n > 0 && n >= max ? -n : 1) : toggle(x.c.id))}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className={cn("block truncate font-semibold", x.c.party && "text-sky-300")}>
                      {x.c.name}
                      {x.self ? " (tu)" : ""}
                    </span>
                    <span className="block truncate text-xs text-white/55">
                      {x.self ? "su di te" : formatDistance(x.metres, "m")}
                      {x.out ? " · fuori gittata" : ""}
                      {x.c.party && !x.self ? " · alleato" : ""}
                    </span>
                  </button>
                  {repeats ? (
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="Meno"
                        disabled={x.out || n === 0}
                        onClick={() => step(x.c.id, -1)}
                        className="inline-flex size-8 items-center justify-center rounded-lg bg-white/10 disabled:opacity-30"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="w-5 text-center font-mono font-bold">{n}</span>
                      <button
                        type="button"
                        aria-label="Più"
                        disabled={x.out || assigned >= max}
                        onClick={() => step(x.c.id, 1)}
                        className="inline-flex size-8 items-center justify-center rounded-lg bg-white/10 disabled:opacity-30"
                      >
                        <Plus size={14} />
                      </button>
                    </span>
                  ) : (
                    <span
                      className={cn("size-5 shrink-0 rounded-full ring-2", n > 0 ? "bg-red-400 ring-red-300/40" : "ring-white/30")}
                      aria-hidden
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {allies.length ? (
        <p className="flex items-center gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-sm text-amber-200 ring-1 ring-amber-400/40">
          <AlertTriangle size={16} className="shrink-0" /> Stai bersagliando {allies.map((x) => x.c.name).join(", ")}: sei sicuro?
        </p>
      ) : null}

      {o.kind === "attack" ? (
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
          {(["normal", "advantage", "disadvantage"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn("h-9 rounded-lg text-sm font-medium", mode === m ? "bg-white text-black" : "text-white/75")}
            >
              {m === "normal" ? "Normale" : m === "advantage" ? "Vantaggio" : "Svantaggio"}
            </button>
          ))}
        </div>
      ) : null}

      {physical && list.length ? (
        <div className="space-y-2 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
          {dmgSlots.length === 0 ? <p className="text-xs text-white/55">Nessun dado da tirare: decide il tiro salvezza.</p> : null}
          {dmgSlots.map((d, i) => (
            <div key={i} className={cn("grid gap-2", o.kind === "attack" ? "grid-cols-[minmax(0,1fr)_4rem_4rem]" : "grid-cols-[minmax(0,1fr)_5rem]")}>
              <span className="self-center truncate text-xs text-white/70">
                {o.kind === "attack" ? `Raggio ${i + 1} → ${d.label}` : d.label}
                <span className="block text-white/45">
                  {o.kind === "attack" && d20s[i] === "20" ? `critico: ${diceOnly(criticalFormula(d.formula)) ?? ""}` : (diceOnly(d.formula) ?? d.formula)}
                </span>
              </span>
              {o.kind === "attack" ? (
                <input
                  inputMode="numeric"
                  aria-label={`d20 del raggio ${i + 1}`}
                  placeholder="d20"
                  value={d20s[i] ?? ""}
                  onChange={(e) => setD20s((v) => Object.assign([...v], { [i]: e.target.value.replace(/[^0-9]/g, "").slice(0, 2) }))}
                  className="h-10 w-full rounded-xl bg-white/90 text-center font-semibold text-black"
                />
              ) : null}
              <input
                inputMode="numeric"
                aria-label={`Dadi di ${d.label}`}
                placeholder="dadi"
                value={dmgs[i] ?? ""}
                onChange={(e) => setDmgs((v) => Object.assign([...v], { [i]: e.target.value.replace(/[^0-9]/g, "").slice(0, 4) }))}
                className="h-10 w-full rounded-xl bg-white/90 text-center font-semibold text-black"
              />
            </div>
          ))}
          {dmgSlots.length ? <p className="text-xs text-white/55">Scrivi la somma dei dadi, senza bonus: li aggiunge l&apos;app.</p> : null}
        </div>
      ) : null}

      {problem && list.length ? <p className="text-xs text-amber-200">{problem}</p> : null}

      <button
        type="button"
        disabled={!ready || busy}
        onClick={() => void send()}
        className={cn(
          "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-bold text-white active:scale-[0.98] disabled:opacity-50",
          o.kind === "heal" ? "bg-emerald-600" : "bg-red-500",
        )}
      >
        {physical ? <Sparkles size={18} /> : <Dices size={18} />} {physical ? "Lancia" : "Tira e lancia"}
      </button>
      <button type="button" onClick={() => setPhysical((v) => !v)} className="w-full py-1 text-center text-sm text-white/60 underline">
        {physical ? "Tira con l'app" : "Uso i dadi fisici"}
      </button>
    </div>
  );
}
