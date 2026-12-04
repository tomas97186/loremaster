"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronUp, Dices, Footprints, Hourglass, ListOrdered, Swords, X } from "lucide-react";
import type { MyAttack, MyCombatant, PublicCombatState } from "@/lib/combat/types";
import type { PublicToken } from "@/lib/live/state";
import { attacksLeft } from "@/lib/combat/attack";
import { conditionLabel, formatModifier } from "@/lib/rules/dnd5e/core";
import { formatDistance, type DistanceUnit } from "@/lib/maps/scale";
import { cn } from "@/lib/utils";
import { endMyTurn, rollMyInitiative, rollMySave, setMyResource } from "@/app/play/combat-actions";
import type { AreaPlacement } from "./area-placement";
import type { MySave } from "@/lib/combat/types";
import { ABILITY_LABEL } from "@/lib/rules/dnd5e/core";
import { InitiativeList } from "./initiative-bar";
import { AttackFlow, type AttackGrid } from "./player-attack";

type Notify = (message: string, tone?: "error" | "info") => void;
type ActionResult = { ok: true; data?: unknown } | { ok: false; error: string };

/** Esegue un'azione di combattimento segnalando errori e stato "occupato". */
function useCombatRun(notify: Notify) {
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<ActionResult>) {
    setBusy(true);
    try {
      const res = await task();
      if (!res.ok) notify(res.error);
      return res;
    } catch {
      notify("Connessione persa: riprova.");
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/**
 * Avvisi di combattimento in alto sul telefono: "Tira l'iniziativa" e
 * "Il tuo turno" con movimento rimasto, azioni e Fine turno.
 */
export function PlayerCombat({
  campaignId,
  state,
  scale,
  tokens,
  grid,
  notify,
  onStartArea,
}: {
  campaignId: string;
  state: PublicCombatState;
  scale: { distance: number; units: DistanceUnit } | null;
  /** Pedine visibili (per i bersagli degli attacchi). */
  tokens: PublicToken[];
  grid: AttackGrid | null;
  notify: Notify;
  onStartArea: (p: AreaPlacement) => void;
}) {
  const combat = state.combat;
  const { busy, run } = useCombatRun(notify);
  const wasMyTurn = useRef(false);
  const [attackingId, setAttackingId] = useState<string | null>(null);
  const outcome = useAttackOutcome(state.myAttacks);

  // Vibrazione quando arriva il proprio turno.
  useEffect(() => {
    if (state.myTurn && !wasMyTurn.current) navigator.vibrate?.([200, 100, 200]);
    wasMyTurn.current = state.myTurn;
  }, [state.myTurn]);

  if (!combat) return null;

  const needInitiative = state.mine.filter((m) => m.initiative == null);
  const current = state.order.find((t) => t.key === combat.current_turn);
  const actingMine = state.myTurn ? state.mine.filter((m) => current?.members.some((x) => x.id === m.id)) : [];
  const pending = state.myAttacks.filter((a) => a.status === "pending");
  const saves = state.mySaves;
  const attacker = attackingId ? actingMine.find((m) => m.id === attackingId) : null;
  if (needInitiative.length === 0 && actingMine.length === 0 && pending.length === 0 && !outcome && saves.length === 0) return null;

  return (
    <div className="flex w-full flex-col gap-2">
      {outcome ? <OutcomeBanner attack={outcome} /> : null}

      {saves.map((sv) =>
        sv.save_total == null ? (
          <SavePrompt key={sv.id} save={sv} busy={busy} onRoll={(die) => run(() => rollMySave(campaignId, sv.id, die))} />
        ) : (
          <div
            key={sv.id}
            className="pointer-events-auto w-full rounded-2xl bg-black/65 px-3 py-2 text-xs text-white/80 ring-1 ring-white/10 backdrop-blur-md"
          >
            {sv.character_name}: TS {ABILITY_LABEL[sv.ability].short} {sv.save_total} —{" "}
            <span className={sv.success ? "text-emerald-300" : "text-red-300"}>{sv.success ? "riuscito" : "fallito"}</span>. Il DM
            applica i danni…
          </div>
        ),
      )}

      {needInitiative.map((m) => (
        <InitiativePrompt key={m.id} me={m} busy={busy} onRoll={(die) => run(() => rollMyInitiative(campaignId, m.id, die))} />
      ))}

      {actingMine.map((m) => (
        <MyTurn
          key={m.id}
          me={m}
          showName={actingMine.length > 1}
          scale={scale}
          busy={busy}
          canAttack={!!grid}
          onAttack={() => setAttackingId(m.id)}
          onToggle={(field, value) => run(() => setMyResource(campaignId, m.id, { field, value }))}
          onEnd={() => run(() => endMyTurn(campaignId, m.id))}
        />
      ))}

      {pending.length ? (
        <div className="pointer-events-auto w-full space-y-0.5 rounded-2xl bg-black/65 px-3 py-2 text-xs ring-1 ring-white/10 backdrop-blur-md">
          {pending.map((a) => (
            <p key={a.id} className="flex items-center gap-2 truncate text-white/80">
              <Hourglass size={13} className="shrink-0 animate-pulse text-amber-300" />
              <span className="truncate">
                {a.attack_name} → {a.target_name}: il DM sta decidendo…
              </span>
            </p>
          ))}
        </div>
      ) : null}

      {attacker && grid ? (
        <AttackFlow
          campaignId={campaignId}
          me={attacker}
          state={state}
          tokens={tokens}
          grid={grid}
          notify={notify}
          onClose={() => setAttackingId(null)}
          onSent={() => setAttackingId(null)}
          onStartArea={(p) => {
            setAttackingId(null);
            onStartArea(p);
          }}
        />
      ) : null}
    </div>
  );
}

/** Ultimo attacco appena risolto dal DM (mostrato per qualche secondo). */
function useAttackOutcome(attacks: MyAttack[]) {
  const seen = useRef<Map<string, string> | null>(null);
  const [shown, setShown] = useState<MyAttack | null>(null);

  useEffect(() => {
    const prev = seen.current;
    seen.current = new Map(attacks.map((a) => [a.id, a.status]));
    if (!prev) return; // primo stato: niente avvisi per attacchi vecchi
    const resolved = attacks.find((a) => prev.get(a.id) === "pending" && (a.status === "hit" || a.status === "miss"));
    if (!resolved) return;
    setShown(resolved);
    navigator.vibrate?.(resolved.status === "hit" ? [120, 60, 120] : 80);
    const t = setTimeout(() => setShown(null), 4000);
    return () => clearTimeout(t);
  }, [attacks]);

  return shown;
}

function OutcomeBanner({ attack }: { attack: MyAttack }) {
  const hit = attack.status === "hit";
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-auto w-full animate-fade-up rounded-2xl px-3 py-2.5 text-center shadow-pop ring-2",
        hit ? "bg-red-600/95 ring-red-300" : "bg-neutral-800/95 ring-white/20",
      )}
    >
      <p className="font-display text-xl font-bold">{hit ? (attack.critical ? "Colpo critico!" : "Colpito!") : "Mancato"}</p>
      <p className="truncate text-xs text-white/80">
        {attack.attack_name} → {attack.target_name}
      </p>
    </div>
  );
}

/**
 * Maniglia in fondo allo schermo (round e turno attuale): toccandola sale
 * il pannello con l'ordine d'iniziativa in verticale.
 */
export function InitiativeDock({
  campaignId,
  state,
  notify,
  className,
}: {
  campaignId: string;
  state: PublicCombatState;
  notify: Notify;
  className?: string;
}) {
  const combat = state.combat;
  const { busy, run } = useCombatRun(notify);
  const [open, setOpen] = useState(false);

  if (!combat) return null;

  const current = state.order.find((t) => t.key === combat.current_turn);
  const turnText =
    combat.status === "setup"
      ? "Iniziativa in corso…"
      : state.myTurn
        ? "È il tuo turno"
        : current
          ? `Turno di ${current.members.map((m) => m.name).join(", ")}`
          : "Il DM sta agendo…";
  const reactionMe = combat.status === "active" && !state.myTurn && state.mine.length === 1 ? state.mine[0] : null;

  return (
    <>
      <div className={cn("flex items-center gap-2 rounded-2xl bg-black/65 py-1 pl-1 pr-1.5 ring-1 ring-white/10 backdrop-blur-md", className)}>
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl px-2 text-left text-sm active:bg-white/10"
        >
          <ListOrdered size={15} className="shrink-0 text-white/60" />
          {combat.status === "active" ? <span className="shrink-0 font-semibold tabular-nums text-white/90">R{combat.round}</span> : null}
          <span className={cn("min-w-0 flex-1 truncate", state.myTurn ? "font-semibold text-emerald-300" : "text-white/80")}>{turnText}</span>
          <ChevronUp size={16} className="shrink-0 text-white/60" />
        </button>
        {reactionMe ? (
          <ResourceChip
            label="Reazione"
            used={reactionMe.reaction_used}
            disabled={busy}
            onClick={() => void run(() => setMyResource(campaignId, reactionMe.id, { field: "reaction_used", value: !reactionMe.reaction_used }))}
          />
        ) : null}
      </div>

      {open ? (
        <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Ordine d'iniziativa">
          <button type="button" aria-label="Chiudi" onClick={() => setOpen(false)} className="absolute inset-0 animate-fade-in bg-black/50" />
          <div className="relative flex max-h-[75dvh] animate-slide-in-up flex-col rounded-t-3xl bg-neutral-950/95 ring-1 ring-white/10 backdrop-blur-md">
            <div className="flex items-center gap-2 px-4 pb-2 pt-3">
              <p className="flex-1 font-display text-lg font-bold">
                Ordine d&apos;iniziativa
                {combat.status === "active" ? <span className="ml-2 text-sm font-normal text-white/55">Round {combat.round}</span> : null}
              </p>
              <button
                type="button"
                aria-label="Chiudi"
                onClick={() => setOpen(false)}
                className="inline-flex size-9 items-center justify-center rounded-xl bg-white/10 text-white/80"
              >
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <InitiativeList state={state} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Richiesta di tiro salvezza (area di un nemico o di un alleato). */
function SavePrompt({ save, busy, onRoll }: { save: MySave; busy: boolean; onRoll: (die: number | null) => Promise<unknown> }) {
  const [manual, setManual] = useState("");
  const n = Number(manual);
  const valid = manual !== "" && Number.isInteger(n) && n >= 1 && n <= 20;
  useEffect(() => {
    navigator.vibrate?.([150, 80, 150]);
  }, []);
  return (
    <div className="pointer-events-auto w-full animate-fade-up rounded-2xl bg-orange-500/95 p-3 text-black shadow-pop">
      <p className="font-display text-lg font-bold">Tiro salvezza su {ABILITY_LABEL[save.ability].long}!</p>
      <p className="text-sm text-black/70">
        {save.character_name} · {save.area_name}
        {save.caster_name ? ` di ${save.caster_name}` : ""} · d20 {formatModifier(save.save_bonus)}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRoll(null)}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-black text-base font-semibold text-white active:scale-95 disabled:opacity-50"
        >
          <Dices size={18} /> Tira
        </button>
        <form
          className="flex flex-1 gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void onRoll(n);
          }}
        >
          <input
            inputMode="numeric"
            aria-label="Risultato del d20 fisico"
            placeholder="d20"
            value={manual}
            onChange={(e) => setManual(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
            className="h-11 w-14 rounded-xl bg-white/80 text-center text-base font-semibold"
          />
          <button type="submit" disabled={busy || !valid} className="h-11 flex-1 rounded-xl bg-black/15 text-sm font-semibold active:scale-95 disabled:opacity-40">
            Ho tirato
          </button>
        </form>
      </div>
    </div>
  );
}

function InitiativePrompt({
  me,
  busy,
  onRoll,
}: {
  me: MyCombatant;
  busy: boolean;
  onRoll: (die: number | null) => Promise<unknown>;
}) {
  const [manual, setManual] = useState("");
  const n = Number(manual);
  const valid = manual !== "" && Number.isInteger(n) && n >= 1 && n <= 20;
  return (
    <div className="pointer-events-auto w-full animate-fade-up rounded-2xl bg-amber-500/95 p-3 text-black shadow-pop">
      <p className="flex items-center gap-2 font-display text-lg font-bold">
        <Swords size={18} /> Tira l&apos;iniziativa!
      </p>
      <p className="text-sm text-black/70">
        {me.name} · d20 {formatModifier(me.initiative_bonus)}
      </p>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onRoll(null)}
          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-black text-base font-semibold text-white active:scale-95 disabled:opacity-50"
        >
          <Dices size={18} /> Tira
        </button>
        <form
          className="flex flex-1 gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void onRoll(n);
          }}
        >
          <input
            inputMode="numeric"
            aria-label="Risultato del d20 fisico"
            placeholder="d20"
            value={manual}
            onChange={(e) => setManual(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
            className="h-11 w-14 rounded-xl bg-white/80 text-center text-base font-semibold"
          />
          <button
            type="submit"
            disabled={busy || !valid}
            className="h-11 flex-1 rounded-xl bg-black/15 text-sm font-semibold active:scale-95 disabled:opacity-40"
          >
            Ho tirato
          </button>
        </form>
      </div>
    </div>
  );
}

function ResourceChip({ label, used, disabled, onClick }: { label: string; used: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={used}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "h-9 shrink-0 rounded-xl px-3 text-sm font-medium ring-1 active:scale-95 disabled:opacity-50",
        used ? "bg-white/5 text-white/40 line-through ring-white/10" : "bg-white/15 text-white ring-white/25",
      )}
    >
      {label}
    </button>
  );
}

function MyTurn({
  me,
  showName,
  scale,
  busy,
  canAttack,
  onAttack,
  onToggle,
  onEnd,
}: {
  me: MyCombatant;
  showName: boolean;
  scale: { distance: number; units: DistanceUnit } | null;
  busy: boolean;
  canAttack: boolean;
  onAttack: () => void;
  onToggle: (field: "action_used" | "bonus_used" | "reaction_used" | "dashed", value: boolean) => void;
  onEnd: () => void;
}) {
  const left = me.movement_left;
  const cells = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
  const chip = "h-8 min-w-0 flex-1 rounded-lg px-1 text-xs font-medium ring-1 active:scale-95 disabled:opacity-50";
  const attacksRemaining = attacksLeft({ perAction: me.attacks_per_action, used: me.attacks_used, actionUsed: me.action_used });
  const left0 = attacksRemaining === 0;
  const anyBonus = me.areas.some((a) => a.castTime === "bonus") || me.spells.some((s) => s.castTime === "bonus");
  const actionLeft = !left0 && me.attacks.length + me.areas.length + me.spells.length > 0;
  const nothingLeft = !actionLeft && (me.bonus_used || !anyBonus);
  const resource = (label: string, field: "action_used" | "bonus_used" | "reaction_used", used: boolean) => (
    <button
      type="button"
      aria-pressed={used}
      disabled={busy}
      onClick={() => onToggle(field, !used)}
      className={cn(chip, used ? "bg-white/5 text-white/40 line-through ring-white/10" : "bg-white/15 text-white ring-white/25")}
    >
      {label}
    </button>
  );
  return (
    <div className="pointer-events-auto w-full animate-fade-up rounded-2xl bg-emerald-950/90 p-2 ring-2 ring-emerald-400 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <p className="shrink-0 pl-1 text-sm font-bold text-emerald-300">{showName ? me.name : "Il tuo turno"}</p>
        <p
          className="flex min-w-0 flex-1 items-center gap-1 truncate text-xs tabular-nums text-white/60"
          title="Movimento rimasto"
        >
          <Footprints size={13} className="shrink-0 text-emerald-300" />
          <span className="font-semibold text-white">{cells(left)}</span>/{cells(left + me.movement_used)}
          {scale ? <span className="truncate"> · {formatDistance(left * scale.distance, scale.units)}</span> : null}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={onEnd}
          className="h-8 shrink-0 rounded-lg bg-emerald-400 px-3 text-sm font-bold text-black active:scale-95 disabled:opacity-50"
        >
          Fine turno
        </button>
      </div>
      {me.conditions.length ? (
        <p className="mt-1 truncate pl-1 text-[11px] text-amber-200">
          {me.conditions.map((c) => `${conditionLabel(c.key)}${c.rounds ? ` (${c.rounds}r)` : ""}`).join(" · ")}
        </p>
      ) : null}
      <div className="mt-1.5 flex gap-1">
        <button
          type="button"
          disabled={busy || !canAttack || nothingLeft}
          onClick={onAttack}
          className={cn(chip, "inline-flex items-center justify-center gap-1 bg-red-500 font-bold text-white ring-red-300 disabled:bg-white/5 disabled:text-white/40 disabled:ring-white/10")}
          title={nothingLeft ? "Azione e Azione bonus già usate" : "Attacca, lancia un incantesimo o usa un'area"}
        >
          <Swords size={13} className="shrink-0" />
          Attacca{me.attacks_per_action > 1 && !left0 ? ` ${attacksRemaining}` : ""}
        </button>
        {resource("Azione", "action_used", me.action_used)}
        {resource("Bonus", "bonus_used", me.bonus_used)}
        {resource("Reazione", "reaction_used", me.reaction_used)}
        <button
          type="button"
          aria-pressed={me.dashed}
          disabled={busy}
          onClick={() => onToggle("dashed", !me.dashed)}
          className={cn(chip, me.dashed ? "bg-emerald-400 text-black ring-emerald-300" : "bg-white/15 text-white ring-white/25")}
          title="Scatto: raddoppia il movimento del turno"
        >
          Scatto
        </button>
      </div>
    </div>
  );
}
