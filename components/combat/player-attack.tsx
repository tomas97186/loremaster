"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ChevronLeft, Crosshair, Dices, Flame, HeartPulse, Sparkles, Swords, X } from "lucide-react";
import type { MyAreaOption, MyAttackOption, MyCombatant, MySpellOption, PublicCombatState, PublicCombatant } from "@/lib/combat/types";
import { SpellCast, spellSummary } from "./player-spell";
import { AREA_SHAPE_LABEL, areaDamageFormula } from "@/lib/combat/area";
import { attacksLeft } from "@/lib/combat/attack";
import { ABILITY_LABEL } from "@/lib/rules/dnd5e/core";
import type { AreaPlacement } from "./area-placement";
import type { PublicToken } from "@/lib/live/state";
import { cellMetres, checkRange, combineMode, rangeLabel, tokenDistanceCells, type RangeCheck } from "@/lib/combat/attack";
import { criticalFormula, formatFormula, parseFormula, type RollMode } from "@/lib/dice";
import { formatModifier } from "@/lib/rules/dnd5e/core";
import { formatDistance, type DistanceUnit } from "@/lib/maps/scale";
import { cn } from "@/lib/utils";
import { attackTarget } from "@/app/play/combat-actions";

type Notify = (message: string, tone?: "error" | "info") => void;

export interface AttackGrid {
  grid_size: number;
  grid_distance: number;
  grid_units: DistanceUnit;
}

interface TargetOption {
  c: PublicCombatant;
  metres: number;
  range: RangeCheck;
}

/** Solo i dadi della formula (per i dadi fisici): "1d8+3" → "1d8". */
function diceOnly(formula: string) {
  try {
    const p = parseFormula(formula);
    return formatFormula({ terms: p.terms.filter((t) => t.type === "dice") }) || null;
  } catch {
    return null;
  }
}

/**
 * Attacco dal telefono: attacco → bersaglio (in portata e visibile) → tiro.
 * L'esito lo decide il DM; qui non arrivano mai CA o danni inflitti.
 */
export function AttackFlow({
  campaignId,
  me,
  state,
  tokens,
  grid,
  notify,
  onClose,
  onSent,
  onStartArea,
}: {
  campaignId: string;
  me: MyCombatant;
  state: PublicCombatState;
  tokens: PublicToken[];
  grid: AttackGrid;
  notify: Notify;
  onClose: () => void;
  onSent: () => void;
  /** Area scelta: il pannello si chiude e si piazza sulla mappa. */
  onStartArea: (p: AreaPlacement) => void;
}) {
  const left = attacksLeft({ perAction: me.attacks_per_action, used: me.attacks_used, actionUsed: me.action_used });
  const usable = me.attacks.length === 1 && me.areas.length === 0 && me.spells.length === 0 && left > 0;
  const [attack, setAttack] = useState<MyAttackOption | null>(usable ? me.attacks[0] : null);
  const [area, setArea] = useState<MyAreaOption | null>(null);
  const [spell, setSpell] = useState<MySpellOption | null>(null);
  const [target, setTarget] = useState<TargetOption | null>(null);
  const [chosenMode, setChosenMode] = useState<RollMode>("normal");
  const [physical, setPhysical] = useState(false);
  const [d20, setD20] = useState("");
  const [dmg, setDmg] = useState("");
  const [busy, setBusy] = useState(false);

  const myToken = tokens.find((t) => t.id === me.token_id) ?? null;
  const metresPerCell = cellMetres({ distance: grid.grid_distance, units: grid.grid_units });

  const targets: TargetOption[] = useMemo(() => {
    if (!attack || !myToken) return [];
    const byId = new Map(tokens.map((t) => [t.id, t]));
    const list: TargetOption[] = [];
    for (const turn of state.order) {
      for (const c of turn.members) {
        if (c.id === me.id || c.defeated || !c.token_id) continue;
        const tok = byId.get(c.token_id);
        if (!tok) continue; // non visibile alle tue pedine
        const metres = tokenDistanceCells(myToken, tok, grid.grid_size) * metresPerCell;
        list.push({ c, metres, range: checkRange(attack, metres) });
      }
    }
    return list.sort((a, b) => Number(a.range === "out") - Number(b.range === "out") || a.metres - b.metres);
  }, [attack, myToken, tokens, state.order, me.id, grid.grid_size, metresPerCell]);

  const mode = combineMode(chosenMode, target?.range === "long");
  const dmgDice = attack ? diceOnly(attack.damage) : null;
  const critDice = dmgDice ? criticalFormula(dmgDice) : null;
  const d20n = Number(d20);
  const d20Valid = d20 !== "" && Number.isInteger(d20n) && d20n >= 1 && d20n <= 20;
  const dmgValid = dmg !== "" && Number.isInteger(Number(dmg));
  const isCrit = physical && d20Valid && d20n === 20;

  async function send() {
    if (!attack || !target || busy) return;
    if (physical && (!d20Valid || !dmgValid)) return;
    setBusy(true);
    try {
      const res = await attackTarget(campaignId, me.id, {
        attackId: attack.id,
        targetId: target.c.id,
        mode: chosenMode,
        d20: physical ? d20n : null,
        damageDice: physical ? Number(dmg) : null,
      });
      if (!res.ok) notify(res.error);
      else onSent();
    } catch {
      notify("Connessione persa: riprova.");
    } finally {
      setBusy(false);
    }
  }

  const step = spell ? "spell" : area ? "area" : !attack ? "attack" : !target ? "target" : "roll";
  const back =
    step === "spell"
      ? () => setSpell(null)
      : step === "area"
      ? () => setArea(null)
      : step === "roll"
        ? () => setTarget(null)
        : step === "target" && !usable
          ? () => setAttack(null)
          : null;
  const title = step === "spell" ? spell!.name : step === "area" ? area!.name : step === "attack" ? "Cosa fai?" : step === "target" ? "Scegli il bersaglio" : "Tira";

  /** Motivo per cui un'area non si può usare ora (null = si può). */
  const areaBlocked = (o: MyAreaOption) => {
    if (o.source === "attack" && left === 0) return "Azione già usata";
    if (o.source === "spell" && o.castTime === "action" && me.action_used) return "Azione già usata";
    if (o.castTime === "bonus" && me.bonus_used) return "Azione bonus già usata";
    if (o.source === "spell" && (o.level ?? 0) > 0) {
      const any = me.slots.some((x) => x.level >= o.level! && x.left > 0) || (!!me.pact && me.pact.level >= o.level! && me.pact.left > 0);
      if (!any) return "Slot esauriti";
    }
    return null;
  };

  /** Motivo per cui un incantesimo a bersaglio non si può lanciare ora (null = si può). */
  const spellBlocked = (o: MySpellOption) => {
    if (o.castTime === "action" && me.action_used) return "Azione già usata";
    if (o.castTime === "bonus" && me.bonus_used) return "Azione bonus già usata";
    if (o.level > 0) {
      const any = me.slots.some((x) => x.level >= o.level && x.left > 0) || (!!me.pact && me.pact.level >= o.level && me.pact.left > 0);
      if (!any) return "Slot esauriti";
    }
    return null;
  };

  return (
    // pointer-events-auto: il pannello nasce dentro il contenitore degli avvisi, che lascia passare i tocchi alla mappa.
    <div className="pointer-events-auto fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Attacco">
      <button type="button" aria-label="Chiudi" onClick={onClose} className="absolute inset-0 animate-fade-in bg-black/50" />
      <div className="relative flex max-h-[85dvh] animate-slide-in-up flex-col rounded-t-3xl bg-neutral-950/95 text-white ring-1 ring-white/10 backdrop-blur-md">
        <div className="flex items-center gap-2 px-3 pb-2 pt-3">
          {back ? (
            <button type="button" aria-label="Indietro" onClick={back} className="inline-flex size-9 items-center justify-center rounded-xl bg-white/10">
              <ChevronLeft size={18} />
            </button>
          ) : (
            <span className="inline-flex size-9 items-center justify-center text-red-400">
              <Swords size={18} />
            </span>
          )}
          <p className="flex-1 font-display text-lg font-bold">{title}</p>
          <button type="button" aria-label="Chiudi" onClick={onClose} className="inline-flex size-9 items-center justify-center rounded-xl bg-white/10 text-white/80">
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {step === "attack" ? (
            me.attacks.length === 0 && me.areas.length === 0 && me.spells.length === 0 ? (
              <p className="py-6 text-center text-sm text-white/60">
                Nessun attacco nella scheda: aggiungilo da Scheda → Modifica → Attacchi (o un incantesimo ad area).
              </p>
            ) : (
              <ul className="space-y-1.5">
                {(me.areas.length || me.spells.length) && me.attacks.length ? (
                  <li className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-white/45">Attacchi</li>
                ) : null}
                {me.attacks.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      disabled={left === 0}
                      onClick={() => setAttack(a)}
                      className="flex w-full items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5 text-left ring-1 ring-white/10 active:bg-white/10 disabled:opacity-40"
                    >
                      <Swords size={16} className="shrink-0 text-white/50" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{a.name}</span>
                        <span className="block truncate text-xs text-white/55">
                          {rangeLabel(a)} · {a.damage}
                          {a.damageType ? ` ${a.damageType}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-lg font-bold">{formatModifier(a.toHit)}</span>
                    </button>
                  </li>
                ))}
                {me.spells.length ? <li className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-white/45">Incantesimi</li> : null}
                {[...me.spells]
                  .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "it"))
                  .map((o) => {
                    const blocked = spellBlocked(o);
                    const Icon = o.kind === "heal" ? HeartPulse : Sparkles;
                    return (
                      <li key={`spell-${o.id}`}>
                        <button
                          type="button"
                          disabled={!!blocked}
                          onClick={() => setSpell(o)}
                          className="flex w-full items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5 text-left ring-1 ring-white/10 active:bg-white/10 disabled:opacity-40"
                        >
                          <Icon size={16} className={cn("shrink-0", o.kind === "heal" ? "text-emerald-400" : "text-violet-300")} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{o.name}</span>
                            <span className="block truncate text-xs text-white/55">{blocked ?? spellSummary(o)}</span>
                          </span>
                          <span className="shrink-0 text-xs text-white/55">{o.level ? `${o.level}° liv.` : "trucchetto"}</span>
                        </button>
                      </li>
                    );
                  })}
                {me.areas.length ? <li className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-white/45">Aree</li> : null}
                {me.areas.map((o) => {
                  const blocked = areaBlocked(o);
                  return (
                    <li key={`${o.source}-${o.id}`}>
                      <button
                        type="button"
                        disabled={!!blocked}
                        onClick={() => setArea(o)}
                        className="flex w-full items-center gap-3 rounded-2xl bg-white/5 px-3 py-2.5 text-left ring-1 ring-white/10 active:bg-white/10 disabled:opacity-40"
                      >
                        <Flame size={16} className="shrink-0 text-red-400" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{o.name}</span>
                          <span className="block truncate text-xs text-white/55">
                            {blocked ??
                              `${AREA_SHAPE_LABEL[o.shape]} ${formatDistance(o.size, "m")} · TS ${ABILITY_LABEL[o.save].short} CD ${o.dc} · ${o.damage}`}
                          </span>
                        </span>
                        {o.level ? <span className="shrink-0 text-xs text-white/55">{o.level}° liv.</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          ) : null}

          {step === "spell" && spell ? (
            <SpellCast
              campaignId={campaignId}
              me={me}
              option={spell}
              state={state}
              tokens={tokens}
              grid={grid}
              notify={notify}
              onSent={onSent}
            />
          ) : null}

          {step === "area" && area ? (
            <AreaSetup me={me} option={area} onStart={onStartArea} />
          ) : null}

          {step === "target" && attack ? (
            !myToken ? (
              <p className="py-6 text-center text-sm text-white/60">La tua pedina non è sulla mappa.</p>
            ) : attack.kind === "ranged" && attack.rangeNormal == null ? (
              <p className="py-6 text-center text-sm text-white/60">Imposta la gittata di «{attack.name}» nella scheda.</p>
            ) : targets.length === 0 ? (
              <p className="py-6 text-center text-sm text-white/60">Nessun bersaglio visibile.</p>
            ) : (
              <>
                <p className="mb-2 text-xs text-white/55">
                  {attack.name} · {rangeLabel(attack)}
                </p>
                <ul className="space-y-1.5">
                  {targets.map((t) => {
                    const out = t.range === "out";
                    return (
                      <li key={t.c.id}>
                        <button
                          type="button"
                          disabled={out}
                          onClick={() => setTarget(t)}
                          className="flex w-full items-center gap-3 rounded-2xl bg-white/5 px-3 py-2 text-left ring-1 ring-white/10 active:bg-white/10 disabled:opacity-40"
                        >
                          <TargetPortrait c={t.c} />
                          <span className="min-w-0 flex-1">
                            <span className={cn("block truncate font-semibold", t.c.party && "text-sky-300")}>{t.c.name}</span>
                            <span className="block truncate text-xs text-white/55">
                              {formatDistance(t.metres, "m")}
                              {out ? " · fuori portata" : t.range === "long" ? " · gittata lunga (svantaggio)" : ""}
                              {t.c.party ? " · alleato" : ""}
                            </span>
                          </span>
                          {!out ? <Crosshair size={18} className="shrink-0 text-red-400" /> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )
          ) : null}

          {step === "roll" && attack && target ? (
            <div className="space-y-3">
              {target.c.party ? (
                <p className="flex items-center gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-sm text-amber-200 ring-1 ring-amber-400/40">
                  <AlertTriangle size={16} className="shrink-0" /> {target.c.name} è un alleato: sei sicuro?
                </p>
              ) : null}
              <div className="rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
                <p className="font-semibold">
                  {attack.name} → {target.c.name}
                </p>
                <p className="text-xs text-white/55">
                  Per colpire {formatModifier(attack.toHit)} · danni {attack.damage}
                  {attack.damageType ? ` ${attack.damageType}` : ""} · {formatDistance(target.metres, "m")}
                </p>
                {target.range === "long" ? <p className="mt-1 text-xs text-amber-200">Gittata lunga: svantaggio automatico.</p> : null}
              </div>

              <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1">
                {(["normal", "advantage", "disadvantage"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={chosenMode === m}
                    onClick={() => setChosenMode(m)}
                    className={cn("h-9 rounded-lg text-sm font-medium", chosenMode === m ? "bg-white text-black" : "text-white/75")}
                  >
                    {m === "normal" ? "Normale" : m === "advantage" ? "Vantaggio" : "Svantaggio"}
                  </button>
                ))}
              </div>
              {mode !== chosenMode ? (
                <p className="-mt-1 text-xs text-white/55">
                  Tiro effettivo: {mode === "normal" ? "normale (vantaggio e svantaggio si annullano)" : "con svantaggio"}.
                </p>
              ) : null}

              {!physical ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send()}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-500 text-base font-bold text-white active:scale-[0.98] disabled:opacity-50"
                >
                  <Dices size={18} /> {target.c.party ? "Attacca l'alleato" : "Tira e attacca"}
                </button>
              ) : (
                <form
                  className="space-y-2 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-white/60">
                      d20 {mode === "advantage" ? "(il più alto)" : mode === "disadvantage" ? "(il più basso)" : ""}
                      <input
                        inputMode="numeric"
                        value={d20}
                        onChange={(e) => setD20(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
                        className="mt-1 h-11 w-full rounded-xl bg-white/90 text-center text-lg font-semibold text-black"
                      />
                    </label>
                    <label className="text-xs text-white/60">
                      Danni: {isCrit ? critDice : dmgDice ?? "dadi"}
                      <input
                        inputMode="numeric"
                        value={dmg}
                        onChange={(e) => setDmg(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
                        className="mt-1 h-11 w-full rounded-xl bg-white/90 text-center text-lg font-semibold text-black"
                      />
                    </label>
                  </div>
                  <p className="text-xs text-white/55">
                    {isCrit
                      ? `Critico! Tira il doppio dei dadi (${critDice}) e scrivi la somma: i bonus li aggiunge l'app.`
                      : "Scrivi la somma dei dadi dei danni, senza bonus: li aggiunge l'app."}
                  </p>
                  <button
                    type="submit"
                    disabled={busy || !d20Valid || !dmgValid}
                    className="h-12 w-full rounded-xl bg-red-500 text-base font-bold text-white active:scale-[0.98] disabled:opacity-50"
                  >
                    {target.c.party ? "Attacca l'alleato" : "Attacca"}
                  </button>
                </form>
              )}
              <button type="button" onClick={() => setPhysical((v) => !v)} className="w-full py-1 text-center text-sm text-white/60 underline">
                {physical ? "Tira con l'app" : "Uso i dadi fisici"}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function TargetPortrait({ c }: { c: PublicCombatant }) {
  const initials = c.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
  return c.image_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={c.image_url} alt="" className="size-9 shrink-0 rounded-full object-cover" />
  ) : (
    <span
      style={{ background: c.color ?? (c.party ? "#2563eb" : "#7a4a2a") }}
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
    >
      {initials || "?"}
    </span>
  );
}

/** Area scelta: slot (incantesimi), dadi dell'app o fisici, poi piazzamento sulla mappa. */
function AreaSetup({ me, option: o, onStart }: { me: MyCombatant; option: MyAreaOption; onStart: (p: AreaPlacement) => void }) {
  const levels = useMemo(() => {
    if (o.source !== "spell" || !o.level) return [];
    const out: { level: number; left: number; pact: boolean }[] = [];
    for (const x of me.slots) if (x.level >= o.level && x.left > 0) out.push({ level: x.level, left: x.left, pact: false });
    if (me.pact && me.pact.level >= o.level && me.pact.left > 0 && !out.some((x) => x.level === me.pact!.level)) {
      out.push({ level: me.pact.level, left: me.pact.left, pact: true });
    }
    return out.sort((a, b) => a.level - b.level);
  }, [me.slots, me.pact, o.source, o.level]);
  const [slot, setSlot] = useState<number | null>(levels[0]?.level ?? null);
  const [physical, setPhysical] = useState(false);
  const [dmg, setDmg] = useState("");

  const formula = areaDamageFormula({
    damage: o.damage,
    upcastDice: o.upcastDice,
    levelsAbove: slot && o.level ? slot - o.level : 0,
  });
  const dice = diceOnly(formula);
  const dmgValid = dmg !== "" && Number.isInteger(Number(dmg));
  const ok = (!o.level || slot != null) && (!physical || dmgValid);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white/5 p-3 text-sm ring-1 ring-white/10">
        <p>
          {AREA_SHAPE_LABEL[o.shape]} {formatDistance(o.size, "m")}
          {o.shape === "line" ? ` × ${formatDistance(o.width, "m")}` : ""}
          {o.range > 0 && o.shape !== "cone" && o.shape !== "line" && o.shape !== "emanation" ? ` · gittata ${formatDistance(o.range, "m")}` : " · da te"}
        </p>
        <p className="text-xs text-white/60">
          TS {ABILITY_LABEL[o.save].long} CD {o.dc} · danni {formula}
          {o.damageType ? ` ${o.damageType}` : ""} · {o.onSave === "half" ? "metà se riesce" : "niente se riesce"}
          {o.castTime === "bonus" ? " · Azione bonus" : ""}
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
                onClick={() => setSlot(l.level)}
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

      {physical ? (
        <label className="block text-xs text-white/60">
          Somma dei dadi dei danni ({dice ?? formula}), senza bonus
          <input
            inputMode="numeric"
            value={dmg}
            onChange={(e) => setDmg(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
            className="mt-1 h-11 w-full rounded-xl bg-white/90 text-center text-lg font-semibold text-black"
          />
        </label>
      ) : null}

      <button
        type="button"
        disabled={!ok}
        onClick={() =>
          onStart({
            me,
            option: o,
            slotLevel: o.level ? slot : null,
            damageDice: physical ? Number(dmg) : null,
            damageFormula: formula,
            aim: null,
          })
        }
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-500 text-base font-bold text-white active:scale-[0.98] disabled:opacity-50"
      >
        <Crosshair size={18} /> Piazza sulla mappa
      </button>
      <button type="button" onClick={() => setPhysical((v) => !v)} className="w-full py-1 text-center text-sm text-white/60 underline">
        {physical ? "Tira i danni con l'app" : "Uso i dadi fisici per i danni"}
      </button>
    </div>
  );
}
