"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Dices,
  Eye,
  EyeOff,
  Flame,
  Footprints,
  Loader2,
  Skull,
  Smartphone,
  Split,
  Swords,
  Trash2,
  Users,
} from "lucide-react";
import type { MapToken } from "@/lib/db/types";
import type { CombatAttack, DmCombatState, DmCombatant } from "@/lib/combat/types";
import { applyMultiplier, damageMultiplier, movementBudget, type DamageMultiplier, type DamageType } from "@/lib/combat/rules";
import { CONDITIONS, DAMAGE_TYPES, HP_STATUS_LABEL, conditionLabel, formatModifier } from "@/lib/rules/dnd5e";
import type { Point } from "@/lib/maps/geometry";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";
import { createStatTokens } from "../actions";
import { DmAreaTool, PendingArea, newDraft, type AreaTarget, type DmAreaDraft } from "./area-panel";
import { MonsterActions, hasMonsterActions } from "./monster-panel";
import {
  addCombatants,
  applyCombatHp,
  cancelCombat,
  changeTurn,
  createCombat,
  dmRollInitiative,
  endCombat,
  moveTurn,
  removeCombatant,
  resolveAttack,
  setCondition,
  setInitiative,
  splitGroup,
  startCombat,
  updateCombatant,
  type CombatSummary,
} from "../combat-actions";

export interface EncounterOption {
  id: string;
  name: string;
  context: string | null;
  xp: number | null;
  monsters: { monster_id: string; name: string; quantity: number }[];
}

type Result = { ok: true; data?: unknown } | { ok: false; error: string };

export function CombatPanel({
  campaignId,
  mapId,
  tokens,
  state,
  encounters,
  selectedTokenId,
  onSelectToken,
  setTokens,
  viewCenter,
  areaDraft,
  setAreaDraft,
  areaTargets,
}: {
  campaignId: string;
  mapId: string;
  tokens: MapToken[];
  state: DmCombatState | null;
  encounters: EncounterOption[];
  selectedTokenId: string | null;
  onSelectToken: (id: string) => void;
  setTokens: React.Dispatch<React.SetStateAction<MapToken[]>>;
  viewCenter: () => Point;
  areaDraft: DmAreaDraft | null;
  setAreaDraft: (d: DmAreaDraft | null) => void;
  areaTargets: AreaTarget[] | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [summary, setSummary] = useState<CombatSummary | null>(null);

  async function run<T extends Result>(task: () => Promise<T>): Promise<T | null> {
    setError(null);
    setBusy(true);
    try {
      const res = await task();
      if (!res.ok) setError(res.error);
      return res;
    } catch {
      setError("Connessione persa: riprova.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <p className="flex items-center gap-2 text-sm text-text-muted">
        <Loader2 size={14} className="animate-spin" /> Collegamento…
      </p>
    );
  }

  const combat = state.combat;

  return (
    <div>
      {error ? (
        <p role="alert" className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notes.length ? (
        <div className="mb-3 rounded-lg bg-gold/10 px-3 py-2 text-sm text-text">
          {notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <button type="button" onClick={() => setNotes([])} className="mt-1 text-xs text-text-muted underline">
            Ok
          </button>
        </div>
      ) : null}

      {summary ? <SummaryCard summary={summary} onClose={() => setSummary(null)} /> : null}

      {!combat ? (
        <NewCombat
          campaignId={campaignId}
          mapId={mapId}
          tokens={tokens}
          encounters={encounters}
          busy={busy}
          run={run}
          setTokens={setTokens}
          viewCenter={viewCenter}
        />
      ) : (
        <Tracker
          campaignId={campaignId}
          state={state as DmCombatState & { combat: NonNullable<DmCombatState["combat"]> }}
          tokens={tokens}
          busy={busy}
          run={run}
          setNotes={setNotes}
          setSummary={setSummary}
          selectedTokenId={selectedTokenId}
          onSelectToken={onSelectToken}
          areaDraft={areaDraft}
          setAreaDraft={setAreaDraft}
          areaTargets={areaTargets}
        />
      )}
    </div>
  );
}

type Run = <T extends Result>(task: () => Promise<T>) => Promise<T | null>;

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="mb-5 border-b border-border pb-5 last:mb-0 last:border-0 last:pb-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Token che possono combattere: PG e token con statistiche (o comunque con un nome). */
function defaultPick(t: MapToken) {
  return !!t.character_id || t.hp_max != null || !!t.monster_id || !!t.npc_id;
}

function TokenPicker({
  tokens,
  picked,
  setPicked,
}: {
  tokens: MapToken[];
  picked: Set<string>;
  setPicked: (s: Set<string>) => void;
}) {
  if (tokens.length === 0) return <p className="text-sm text-text-muted">Nessun token disponibile sulla mappa.</p>;
  const all = tokens.every((t) => picked.has(t.id));
  return (
    <div>
      <button
        type="button"
        className="mb-1.5 text-xs text-accent hover:underline"
        onClick={() => setPicked(all ? new Set() : new Set(tokens.map((t) => t.id)))}
      >
        {all ? "Deseleziona tutti" : "Seleziona tutti"}
      </button>
      <ul className="max-h-64 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
        {tokens.map((t) => (
          <li key={t.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-surface-2">
              <input
                type="checkbox"
                checked={picked.has(t.id)}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(t.id);
                  else next.delete(t.id);
                  setPicked(next);
                }}
              />
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.character_id ? <span className="text-[10px] font-semibold uppercase text-info">PG</span> : null}
              {t.hidden ? <EyeOff size={12} className="text-text-muted" /> : null}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------------------
// nuovo combattimento
// ---------------------------------------------------------------------------

function NewCombat({
  campaignId,
  mapId,
  tokens,
  encounters,
  busy,
  run,
  setTokens,
  viewCenter,
}: {
  campaignId: string;
  mapId: string;
  tokens: MapToken[];
  encounters: EncounterOption[];
  busy: boolean;
  run: Run;
  setTokens: React.Dispatch<React.SetStateAction<MapToken[]>>;
  viewCenter: () => Point;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(tokens.filter(defaultPick).map((t) => t.id)));
  const [group, setGroup] = useState(true);
  const [encounterId, setEncounterId] = useState("");
  const [hiddenPlaced, setHiddenPlaced] = useState(true);
  const [placedFor, setPlacedFor] = useState<string | null>(null);
  const encounter = encounters.find((e) => e.id === encounterId);

  async function placeEncounter() {
    if (!encounter) return;
    const created: MapToken[] = [];
    const res = await run(async () => {
      try {
        for (const m of encounter.monsters) {
          const ts = await createStatTokens(campaignId, mapId, {
            source: "monster",
            id: m.monster_id,
            count: Math.min(20, m.quantity),
            hpMode: "average",
            center: viewCenter(),
            hidden: hiddenPlaced,
          });
          created.push(...ts);
        }
        return { ok: true } as const;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : "Piazzamento non riuscito." } as const;
      }
    });
    if (created.length) {
      setTokens((ts) => [...ts, ...created.filter((c) => !ts.some((t) => t.id === c.id))]);
      setPicked((p) => new Set([...p, ...created.map((c) => c.id)]));
    }
    if (res?.ok) setPlacedFor(encounter.id);
  }

  return (
    <>
      <Section title="Nuovo combattimento">
        <p className="mb-3 text-sm text-text-muted">
          Scegli chi combatte. I giocatori tireranno l&apos;iniziativa dal telefono; tu tiri per mostri e NPC.
        </p>

        {encounters.length ? (
          <div className="mb-4 rounded-xl border border-border bg-surface-2/40 p-3">
            <label className="mb-1 block text-xs font-medium" htmlFor="combat-encounter">
              Da un incontro pianificato (facoltativo)
            </label>
            <Select
              id="combat-encounter"
              className="min-h-9 py-1.5"
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
            >
              <option value="">— Nessuno —</option>
              {encounters.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                  {e.context ? ` · ${e.context}` : ""}
                </option>
              ))}
            </Select>
            {encounter ? (
              <div className="mt-2 text-sm">
                {encounter.monsters.length ? (
                  <>
                    <p className="text-text-muted">
                      {encounter.monsters.map((m) => `${m.quantity}× ${m.name}`).join(", ")}
                    </p>
                    <label className="mt-2 flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={hiddenPlaced} onChange={(e) => setHiddenPlaced(e.target.checked)} />
                      Piazzali nascosti ai giocatori
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="mt-2"
                      disabled={busy || placedFor === encounter.id}
                      onClick={() => void placeEncounter()}
                    >
                      {placedFor === encounter.id ? "Mostri piazzati" : "Piazza i mostri al centro della vista"}
                    </Button>
                  </>
                ) : (
                  <p className="text-text-muted">Nessun mostro collegato a questo incontro.</p>
                )}
              </div>
            ) : null}
          </div>
        ) : null}

        <TokenPicker tokens={tokens} picked={picked} setPicked={setPicked} />
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={group} onChange={(e) => setGroup(e.target.checked)} />
          <span>
            Raggruppa i mostri dello stesso tipo
            <span className="block text-xs text-text-muted">Un tiro e un turno per gruppo; potrai separarli.</span>
          </span>
        </label>
        <Button
          type="button"
          className="mt-4 w-full"
          disabled={busy || picked.size === 0}
          onClick={() =>
            void run(() => createCombat(campaignId, mapId, { tokenIds: [...picked], group, encounterId: encounterId || null }))
          }
        >
          <Swords /> Prepara il combattimento ({picked.size})
        </Button>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// tracker
// ---------------------------------------------------------------------------

type ActiveState = DmCombatState & { combat: NonNullable<DmCombatState["combat"]> };

function Tracker({
  campaignId,
  state,
  tokens,
  busy,
  run,
  setNotes,
  setSummary,
  selectedTokenId,
  onSelectToken,
  areaDraft,
  setAreaDraft,
  areaTargets,
}: {
  campaignId: string;
  state: ActiveState;
  tokens: MapToken[];
  busy: boolean;
  run: Run;
  setNotes: (n: string[]) => void;
  setSummary: (s: CombatSummary) => void;
  selectedTokenId: string | null;
  onSelectToken: (id: string) => void;
  areaDraft: DmAreaDraft | null;
  setAreaDraft: (d: DmAreaDraft | null) => void;
  areaTargets: AreaTarget[] | null;
}) {
  const { combat, combatants } = state;
  const byId = useMemo(() => new Map(combatants.map((c) => [c.id, c])), [combatants]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState(false);

  const setup = combat.status === "setup";
  const missing = combatants.filter((c) => c.initiative == null);
  const waitingPlayers = missing.filter((c) => c.kind === "pc" && c.has_player);
  const current = state.turns.find((t) => t.key === combat.current_turn);
  const currentMembers = (current?.memberIds ?? []).map((id) => byId.get(id)!).filter(Boolean);
  const outside = tokens.filter((t) => !combatants.some((c) => c.token_id === t.id));

  const monsterActions = (m: DmCombatant, onTurn: boolean) =>
    !setup && hasMonsterActions(m) && !m.defeated ? (
      <MonsterActions
        key={`${m.id}:${combat.round}:${onTurn}`}
        campaignId={campaignId}
        combatId={combat.id}
        c={m}
        combatants={combatants}
        spells={state.monsterSpells}
        defaultTargets={[...targets]}
        onTurn={onTurn}
        busy={busy}
        run={run}
        setNotes={setNotes}
        setAreaDraft={setAreaDraft}
      />
    ) : null;

  const toggleTarget = (id: string) =>
    setTargets((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      {state.areas.length ? (
        <Section title={`Aree e incantesimi da confermare (${state.areas.length})`}>
          <div className="space-y-2">
            {state.areas.map((a) => (
              <PendingArea key={a.id} campaignId={campaignId} area={a} byId={byId} busy={busy} run={run} setNotes={setNotes} />
            ))}
          </div>
        </Section>
      ) : null}

      {areaDraft && !setup ? (
        <div className="mb-4">
          <DmAreaTool
            campaignId={campaignId}
            combatId={combat.id}
            combatants={combatants}
            draft={areaDraft}
            setDraft={setAreaDraft}
            targets={areaTargets}
            busy={busy}
            run={run}
          />
        </div>
      ) : null}

      {state.attacks.length ? (
        <Section title={`Attacchi da confermare (${state.attacks.length})`}>
          <div className="space-y-2">
            {state.attacks.map((a) => (
              <PendingAttack key={a.id} campaignId={campaignId} attack={a} byId={byId} busy={busy} run={run} setNotes={setNotes} />
            ))}
          </div>
        </Section>
      ) : null}

      {/* intestazione */}
      <div className="mb-4 rounded-xl border border-border bg-surface-2/50 p-3">
        {setup ? (
          <>
            <p className="font-display text-lg font-semibold">Preparazione</p>
            <p className="text-sm text-text-muted">
              {missing.length
                ? `Mancano ${missing.length} iniziative${waitingPlayers.length ? ` (${waitingPlayers.length} dai telefoni)` : ""}.`
                : "Tutte le iniziative sono pronte."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void run(() => dmRollInitiative(campaignId, combat.id, { scope: "monsters" }))}
              >
                <Dices /> Tira per i mostri
              </Button>
              {missing.length ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  title="Tira anche per i PG che non hanno ancora l'iniziativa"
                  onClick={() => void run(() => dmRollInitiative(campaignId, combat.id, { scope: "missing" }))}
                >
                  Tira per tutti i mancanti
                </Button>
              ) : null}
            </div>
            <div className="mt-3 flex gap-2">
              <Button
                type="button"
                className="flex-1"
                disabled={busy}
                onClick={() => {
                  if (missing.length && !window.confirm("Alcuni partecipanti non hanno l'iniziativa: andranno in fondo. Iniziare comunque?")) return;
                  void run(() => startCombat(campaignId, combat.id));
                }}
              >
                <Swords /> Inizia
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => window.confirm("Annullare il combattimento?") && void run(() => cancelCombat(campaignId, combat.id))}
              >
                Annulla
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-display text-lg font-semibold">Round {combat.round}</p>
              <p className="text-xs text-text-muted">{combatants.filter((c) => c.defeated).length} sconfitti</p>
            </div>
            <p className="truncate text-sm">
              Turno di <span className="font-semibold">{currentMembers.map((m) => m.name).join(", ") || "—"}</span>
            </p>
            <div className="mt-3 flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                title="Turno precedente"
                aria-label="Turno precedente"
                disabled={busy}
                onClick={() => void run(() => changeTurn(campaignId, combat.id, -1, combat.version))}
              >
                <ChevronLeft />
              </Button>
              <Button
                type="button"
                className="flex-1"
                disabled={busy}
                onClick={() => void run(() => changeTurn(campaignId, combat.id, 1, combat.version))}
              >
                Turno successivo <ChevronRight />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                title="Area d'effetto (soffio, incantesimo, trappola…)"
                aria-label="Area d'effetto"
                disabled={busy || !!areaDraft}
                onClick={() => setAreaDraft(newDraft(currentMembers.find((m) => !m.character_id && !m.defeated) ?? null))}
              >
                <Flame />
              </Button>
            </div>
          </>
        )}
      </div>

      {/* risorse del turno attuale */}
      {!setup && currentMembers.length ? (
        <Section title="Turno attuale">
          {currentMembers
            .filter((m) => !m.defeated)
            .map((m) => (
              <TurnResources key={m.id} campaignId={campaignId} c={m} busy={busy} run={run}>
                {monsterActions(m, true)}
              </TurnResources>
            ))}
        </Section>
      ) : null}

      {/* ordine */}
      <Section
        title="Ordine d'iniziativa"
        right={
          targets.size ? (
            <button type="button" className="text-xs text-accent hover:underline" onClick={() => setTargets(new Set())}>
              Deseleziona ({targets.size})
            </button>
          ) : null
        }
      >
        <ol className="space-y-1.5">
          {state.turns.map((turn, i) => {
            const members = turn.memberIds.map((id) => byId.get(id)!).filter(Boolean);
            const isCurrent = !setup && turn.key === combat.current_turn;
            const prev = state.turns[i - 1];
            const next = state.turns[i + 1];
            const canUp = !!prev && prev.initiative === turn.initiative;
            const canDown = !!next && next.initiative === turn.initiative;
            return (
              <li
                key={turn.key}
                className={cn(
                  "rounded-xl border p-1.5",
                  isCurrent ? "border-success bg-success/10" : "border-border",
                  members.every((m) => m.defeated) && "opacity-55",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <InitiativeInput
                    value={turn.initiative}
                    disabled={busy}
                    onChange={(v) => void run(() => setInitiative(campaignId, members[0].id, v))}
                  />
                  <div className="min-w-0 flex-1 text-[11px] text-text-muted">
                    {members.length > 1 ? (
                      <span className="flex items-center gap-1">
                        <Users size={12} /> Gruppo di {members.length}
                      </span>
                    ) : null}
                    {turn.initiative == null && members.some((m) => m.kind === "pc" && m.has_player) ? (
                      <span className="flex items-center gap-1 text-info">
                        <Smartphone size={12} /> tira dal telefono…
                      </span>
                    ) : null}
                  </div>
                  <IconBtn
                    label="Tira l'iniziativa"
                    disabled={busy}
                    onClick={() => void run(() => dmRollInitiative(campaignId, combat.id, { ids: [members[0].id] }))}
                  >
                    <Dices size={14} />
                  </IconBtn>
                  {members.length > 1 ? (
                    <IconBtn label="Separa il gruppo" disabled={busy} onClick={() => void run(() => splitGroup(campaignId, members[0].id))}>
                      <Split size={14} />
                    </IconBtn>
                  ) : null}
                  {canUp || canDown ? (
                    <>
                      <IconBtn label="Prima (a parità)" disabled={busy || !canUp} onClick={() => void run(() => moveTurn(campaignId, combat.id, turn.key, -1))}>
                        <ArrowUp size={14} />
                      </IconBtn>
                      <IconBtn label="Dopo (a parità)" disabled={busy || !canDown} onClick={() => void run(() => moveTurn(campaignId, combat.id, turn.key, 1))}>
                        <ArrowDown size={14} />
                      </IconBtn>
                    </>
                  ) : null}
                </div>
                <ul className="mt-1 space-y-0.5">
                  {members.map((m) => (
                    <CombatantRow
                      key={m.id}
                      c={m}
                      campaignId={campaignId}
                      open={openId === m.id}
                      onToggleOpen={() => setOpenId(openId === m.id ? null : m.id)}
                      targeted={targets.has(m.id)}
                      onToggleTarget={() => toggleTarget(m.id)}
                      selected={!!m.token_id && m.token_id === selectedTokenId}
                      onSelectToken={onSelectToken}
                      busy={busy}
                      run={run}
                      actions={isCurrent ? null : monsterActions(m, false)}
                    />
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>

        <div className="mt-3">
          {adding ? (
            <AddParticipants
              tokens={outside}
              busy={busy}
              onCancel={() => setAdding(false)}
              onAdd={async (ids, group) => {
                const res = await run(() => addCombatants(campaignId, combat.id, { tokenIds: ids, group }));
                if (res?.ok) setAdding(false);
              }}
            />
          ) : (
            <Button type="button" size="sm" variant="ghost" disabled={outside.length === 0} onClick={() => setAdding(true)}>
              + Aggiungi partecipanti
            </Button>
          )}
        </div>
      </Section>

      {/* danni e cure */}
      <HpBox
        campaignId={campaignId}
        combatId={combat.id}
        targets={[...targets].map((id) => byId.get(id)!).filter(Boolean)}
        busy={busy}
        run={run}
        onDone={(n) => {
          setNotes(n);
        }}
      />

      {/* registro */}
      <Section title="Registro">
        <ul className="max-h-60 space-y-1 overflow-y-auto text-[13px]">
          {state.log.map((l) => (
            <li key={l.id} className={cn("leading-snug", l.kind === "round" || l.kind === "start" ? "font-semibold" : "text-text-muted")}>
              {l.public ? null : <EyeOff size={11} className="mr-1 inline text-text-muted" aria-label="solo DM" />}
              {l.text}
            </li>
          ))}
        </ul>
      </Section>

      {!setup ? (
        <Button type="button" variant="secondary" className="w-full" disabled={busy} onClick={() => setEnding(true)}>
          Termina il combattimento
        </Button>
      ) : null}

      <EndModal
        open={ending}
        hasEncounter={!!combat.encounter_id}
        busy={busy}
        onClose={() => setEnding(false)}
        onConfirm={async (completeEncounter) => {
          const res = await run(() => endCombat(campaignId, combat.id, { completeEncounter }));
          if (res?.ok && res.data) {
            setSummary(res.data);
            setEnding(false);
          }
        }}
      />
    </>
  );
}

function IconBtn({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-2 hover:text-text disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function InitiativeInput({ value, disabled, onChange }: { value: number | null; disabled: boolean; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value == null ? "" : String(value));
  }
  const commit = () => {
    const t = text.trim();
    if (t === "") {
      if (value != null) onChange(null);
      return;
    }
    const n = Number(t);
    if (Number.isInteger(n) && n !== value) onChange(n);
    else setText(value == null ? "" : String(value));
  };
  return (
    <input
      aria-label="Iniziativa"
      title="Iniziativa (modificabile)"
      inputMode="numeric"
      disabled={disabled}
      value={text}
      placeholder="—"
      onChange={(e) => setText(e.target.value.replace(/[^0-9-]/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="h-8 w-11 shrink-0 rounded-lg border border-border bg-surface text-center font-display text-base font-semibold tabular-nums"
    />
  );
}

function hpTone(c: DmCombatant) {
  switch (c.status) {
    case "down":
    case "dead":
      return "text-text-muted";
    case "bloodied":
      return "text-danger";
    case "wounded":
      return "text-gold";
    default:
      return "text-success";
  }
}

function CombatantRow({
  c,
  campaignId,
  open,
  onToggleOpen,
  targeted,
  onToggleTarget,
  selected,
  onSelectToken,
  busy,
  run,
  actions,
}: {
  c: DmCombatant;
  campaignId: string;
  actions?: ReactNode;
  open: boolean;
  onToggleOpen: () => void;
  targeted: boolean;
  onToggleTarget: () => void;
  selected: boolean;
  onSelectToken: (id: string) => void;
  busy: boolean;
  run: Run;
}) {
  const timers = new Map(c.condition_timers.map((t) => [t.key, t.rounds]));
  return (
    <li className={cn("rounded-lg", selected && "bg-accent/10")}>
      <div className="flex items-center gap-1.5 px-1 py-0.5">
        <input type="checkbox" aria-label={`Bersaglio: ${c.name}`} checked={targeted} onChange={onToggleTarget} />
        <button
          type="button"
          onClick={() => c.token_id && onSelectToken(c.token_id)}
          className={cn("min-w-0 flex-1 truncate text-left text-sm", c.defeated && "line-through")}
          title={c.token_id ? "Seleziona sulla mappa" : undefined}
        >
          {c.hidden ? <EyeOff size={12} className="mr-1 inline text-text-muted" /> : null}
          {c.name}
          {c.kind === "pc" ? <span className="ml-1 text-[10px] font-semibold uppercase text-info">PG</span> : null}
        </button>
        {c.hp ? (
          <span className={cn("shrink-0 text-xs font-semibold tabular-nums", hpTone(c))} title={c.status ? HP_STATUS_LABEL[c.status] : undefined}>
            {c.hp.current}/{c.hp.max}
            {c.hp.temp ? <span className="text-info">+{c.hp.temp}</span> : null}
          </span>
        ) : null}
        {c.ac != null ? (
          <span className="shrink-0 rounded bg-surface-3 px-1 text-[11px] tabular-nums" title="Classe Armatura">
            CA {c.ac}
          </span>
        ) : null}
        <IconBtn label={open ? "Chiudi dettagli" : "Dettagli"} onClick={onToggleOpen}>
          <ChevronDown size={14} className={cn("transition-transform", open && "rotate-180")} />
        </IconBtn>
      </div>
      {c.conditions.length || c.concentration ? (
        <div className="flex flex-wrap gap-1 px-6 pb-1">
          {c.conditions.map((k) => (
            <span key={k} className="rounded-full bg-accent/15 px-1.5 text-[10px] text-text">
              {conditionLabel(k)}
              {timers.has(k) ? ` · ${timers.get(k)}r` : ""}
            </span>
          ))}
          {c.concentration ? (
            <span className="rounded-full bg-info/15 px-1.5 text-[10px] text-info">◎ {c.concentration}</span>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <CombatantDetails c={c} campaignId={campaignId} busy={busy} run={run}>
          {actions}
        </CombatantDetails>
      ) : null}
    </li>
  );
}

function CombatantDetails({
  c,
  campaignId,
  busy,
  run,
  children,
}: {
  c: DmCombatant;
  campaignId: string;
  busy: boolean;
  run: Run;
  children?: ReactNode;
}) {
  const [rounds, setRounds] = useState("");
  const [conc, setConc] = useState(c.concentration ?? "");
  const r = Number(rounds);
  const duration = rounds.trim() !== "" && Number.isInteger(r) && r > 0 ? r : null;
  return (
    <div className="mx-1 mb-1.5 mt-0.5 space-y-3 rounded-lg border border-border bg-surface-2/40 p-2.5">
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => updateCombatant(campaignId, c.id, { hidden: !c.hidden }))}>
          {c.hidden ? <Eye /> : <EyeOff />} {c.hidden ? "Rivela" : "Nascondi"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void run(() => updateCombatant(campaignId, c.id, { defeated: !c.defeated }))}
        >
          <Skull /> {c.defeated ? "Non sconfitto" : "Sconfitto"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => window.confirm(`Togliere ${c.name} dal combattimento?`) && void run(() => removeCombatant(campaignId, c.id))}
        >
          <Trash2 /> Togli
        </Button>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <p className="text-xs font-medium">Condizioni</p>
          <label className="flex items-center gap-1 text-[11px] text-text-muted">
            Durata
            <input
              inputMode="numeric"
              value={rounds}
              placeholder="∞"
              onChange={(e) => setRounds(e.target.value.replace(/[^0-9]/g, ""))}
              className="h-6 w-10 rounded border border-border bg-surface text-center text-xs"
            />
            round
          </label>
        </div>
        <div className="flex flex-wrap gap-1">
          {CONDITIONS.map((cnd) => {
            const on = c.conditions.includes(cnd.key);
            return (
              <button
                key={cnd.key}
                type="button"
                aria-pressed={on}
                disabled={busy}
                onClick={() => void run(() => setCondition(campaignId, c.id, { key: cnd.key, on: !on, rounds: on ? null : duration }))}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] ring-1 transition-colors disabled:opacity-50",
                  on ? "bg-accent text-on-accent ring-accent" : "text-text-muted ring-border hover:text-text",
                )}
              >
                {cnd.label}
              </button>
            );
          })}
        </div>
        <p className="mt-1 text-[11px] text-text-muted">Con una durata, la condizione scade alla fine del turno di {c.name} dopo quei round.</p>
      </div>

      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => updateCombatant(campaignId, c.id, { concentration: conc.trim() || null }));
        }}
      >
        <Input
          aria-label="Concentrazione"
          placeholder="Concentrazione (incantesimo)"
          value={conc}
          onChange={(e) => setConc(e.target.value)}
          className="min-h-8 flex-1 px-2 py-1 text-sm"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={busy || (conc.trim() || null) === c.concentration}>
          Salva
        </Button>
      </form>

      <p className="text-[11px] text-text-muted">
        Iniziativa {formatModifier(c.initiative_bonus)} · Velocità {c.speed_cells} caselle
      </p>
      {children ? (
        <div>
          <p className="text-xs font-medium">Azioni (reazioni e leggendarie fuori turno)</p>
          {children}
        </div>
      ) : null}
    </div>
  );
}

function TurnResources({
  campaignId,
  c,
  busy,
  run,
  children,
}: {
  campaignId: string;
  c: DmCombatant;
  busy: boolean;
  run: Run;
  children?: ReactNode;
}) {
  const budget = movementBudget({ speed: c.speed_cells, dashed: c.dashed, conditions: c.conditions });
  const flags: [keyof Pick<DmCombatant, "action_used" | "bonus_used" | "reaction_used">, string][] = [
    ["action_used", "Azione"],
    ["bonus_used", "Bonus"],
    ["reaction_used", "Reazione"],
  ];
  return (
    <div className="mb-2 rounded-lg border border-border p-2 last:mb-0">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
        <span className="truncate font-medium">{c.name}</span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums text-text-muted" title="Movimento usato / disponibile">
          <Footprints size={13} /> {formatCells(c.movement_used)}/{budget}
          {c.movement_used ? (
            <button
              type="button"
              className="ml-1 text-[11px] text-accent hover:underline"
              disabled={busy}
              onClick={() => void run(() => updateCombatant(campaignId, c.id, { movement_used: 0 }))}
            >
              azzera
            </button>
          ) : null}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {flags.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={c[k]}
            disabled={busy}
            onClick={() => void run(() => updateCombatant(campaignId, c.id, { [k]: !c[k] }))}
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] ring-1",
              c[k] ? "bg-surface-3 text-text-muted line-through ring-border" : "text-text ring-border-strong",
            )}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={c.dashed}
          disabled={busy}
          onClick={() => void run(() => updateCombatant(campaignId, c.id, { dashed: !c.dashed }))}
          className={cn("rounded-full px-2 py-0.5 text-[11px] ring-1", c.dashed ? "bg-accent text-on-accent ring-accent" : "text-text ring-border-strong")}
        >
          Scatto
        </button>
      </div>
      {children}
    </div>
  );
}

function formatCells(n: number) {
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

function AddParticipants({
  tokens,
  busy,
  onAdd,
  onCancel,
}: {
  tokens: MapToken[];
  busy: boolean;
  onAdd: (ids: string[], group: boolean) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [group, setGroup] = useState(true);
  return (
    <div className="rounded-xl border border-border p-2.5">
      <TokenPicker tokens={tokens} picked={picked} setPicked={setPicked} />
      <label className="mt-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />
        Unisci ai gruppi dello stesso tipo
      </label>
      <div className="mt-2 flex gap-2">
        <Button type="button" size="sm" disabled={busy || picked.size === 0} onClick={() => onAdd([...picked], group)}>
          Aggiungi ({picked.size})
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Annulla
        </Button>
      </div>
      <p className="mt-2 text-[11px] text-text-muted">Chi entra dopo tira l&apos;iniziativa dalla riga dell&apos;ordine.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// danni e cure a più bersagli
// ---------------------------------------------------------------------------

const MULTS: { v: DamageMultiplier; label: string }[] = [
  { v: 1, label: "×1" },
  { v: 0.5, label: "½" },
  { v: 2, label: "×2" },
  { v: 0, label: "0" },
];

function HpBox({
  campaignId,
  combatId,
  targets,
  busy,
  run,
  onDone,
}: {
  campaignId: string;
  combatId: string;
  targets: DmCombatant[];
  busy: boolean;
  run: Run;
  onDone: (notes: string[]) => void;
}) {
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<DamageType | "">("");
  const [overrides, setOverrides] = useState<Record<string, DamageMultiplier>>({});
  const n = Number(amount);
  const valid = amount.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 9999 && targets.length > 0;

  const multOf = (c: DmCombatant): DamageMultiplier =>
    overrides[`${c.id}:${type}`] ?? (c.defenses ? damageMultiplier(c.defenses, type || null) : 1);

  async function apply(kind: "damage" | "heal") {
    const res = await run(() =>
      applyCombatHp(campaignId, combatId, {
        kind,
        amount: n,
        damageType: kind === "damage" && type ? type : null,
        targets: targets.map((c) => ({ id: c.id, multiplier: kind === "damage" ? multOf(c) : 1 })),
      }),
    );
    if (res?.ok) {
      setAmount("");
      onDone(res.data?.notes ?? []);
    }
  }

  return (
    <Section title="Danni e cure">
      {targets.length === 0 ? (
        <p className="text-sm text-text-muted">Spunta uno o più bersagli nell&apos;ordine d&apos;iniziativa.</p>
      ) : (
        <>
          <ul className="mb-2 space-y-1">
            {targets.map((c) => {
              const m = multOf(c);
              return (
                <li key={c.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="flex rounded-md border border-border p-0.5" role="radiogroup" aria-label={`Moltiplicatore per ${c.name}`}>
                    {MULTS.map((x) => (
                      <button
                        key={x.v}
                        type="button"
                        role="radio"
                        aria-checked={m === x.v}
                        title={x.v === 0.5 ? "Resistenza" : x.v === 2 ? "Vulnerabilità" : x.v === 0 ? "Immunità" : "Normale"}
                        onClick={() => setOverrides((o) => ({ ...o, [`${c.id}:${type}`]: x.v }))}
                        className={cn("rounded px-1.5 text-[11px]", m === x.v ? "bg-accent text-on-accent" : "text-text-muted")}
                      >
                        {x.label}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          <Select
            aria-label="Tipo di danno"
            className="mb-2 min-h-9 py-1.5"
            value={type}
            onChange={(e) => setType(e.target.value as DamageType | "")}
          >
            <option value="">Tipo di danno (facoltativo)</option>
            {DAMAGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void apply("damage");
            }}
          >
            <Input
              inputMode="numeric"
              aria-label="Quantità"
              placeholder="PF"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
              className="min-h-9 w-16 px-2 py-1.5 text-center"
            />
            <Button type="submit" size="sm" variant="danger" className="h-9 flex-1" disabled={!valid || busy}>
              Danni
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 flex-1 text-success"
              disabled={!valid || busy}
              onClick={() => void apply("heal")}
            >
              Cura
            </Button>
          </form>
          <p className="mt-1.5 text-[11px] text-text-muted">
            Il moltiplicatore è suggerito dal blocco statistiche in base al tipo; i PF temporanei assorbono prima.
          </p>
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// fine
// ---------------------------------------------------------------------------

function EndModal({
  open,
  hasEncounter,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  hasEncounter: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: (completeEncounter: boolean) => void;
}) {
  const [complete, setComplete] = useState(true);
  return (
    <Modal open={open} onClose={onClose} title="Terminare il combattimento?">
      <p className="text-sm text-text-muted">I PF restano sulle schede e sui token. Il registro resta consultabile nel riepilogo.</p>
      {hasEncounter ? (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} />
          Segna l&apos;incontro come completato
        </label>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Annulla
        </Button>
        <Button type="button" disabled={busy} onClick={() => onConfirm(complete)}>
          Termina
        </Button>
      </div>
    </Modal>
  );
}

function SummaryCard({ summary, onClose }: { summary: CombatSummary; onClose: () => void }) {
  const xp = summary.xpDefeated;
  const per = summary.partySize ? Math.floor(xp / summary.partySize) : null;
  return (
    <div className="mb-4 rounded-xl border border-success/40 bg-success/10 p-3 text-sm">
      <p className="font-display text-lg font-semibold">Combattimento terminato</p>
      <p className="mt-1">
        {summary.rounds} round · {summary.defeated.length} nemici sconfitti
      </p>
      <p className="mt-1">
        PE dai nemici sconfitti: <span className="font-semibold tabular-nums">{xp.toLocaleString("it-IT")}</span>
        {per != null ? ` (${per.toLocaleString("it-IT")} a testa per ${summary.partySize} PG)` : ""}
      </p>
      {summary.xpAll !== xp ? (
        <p className="text-text-muted">Tutti i nemici: {summary.xpAll.toLocaleString("it-IT")} PE</p>
      ) : null}
      {summary.encounterXp != null ? (
        <p className="text-text-muted">PE indicati nell&apos;incontro: {summary.encounterXp.toLocaleString("it-IT")}</p>
      ) : null}
      {summary.defeated.length ? <p className="mt-1 text-text-muted">{summary.defeated.join(", ")}</p> : null}
      <button type="button" onClick={onClose} className="mt-2 text-xs text-accent hover:underline">
        Chiudi
      </button>
    </div>
  );
}

const DEFENSE_LABEL: Record<DamageMultiplier, string> = { 1: "Normale", 0.5: "Resiste (½)", 2: "Vulnerabile (×2)", 0: "Immune (0)" };

/** Attacco di un giocatore in attesa: tiro contro CA, danni con resistenze, Colpito/Mancato/Annulla. */
function PendingAttack({
  campaignId,
  attack: a,
  byId,
  busy,
  run,
  setNotes,
}: {
  campaignId: string;
  attack: CombatAttack;
  byId: Map<string, DmCombatant>;
  busy: boolean;
  run: Run;
  setNotes: (n: string[]) => void;
}) {
  const attacker = byId.get(a.attacker_id);
  const target = byId.get(a.target_id);
  const initialMult = ([0, 0.5, 1, 2] as const).includes(a.multiplier as DamageMultiplier) ? (a.multiplier as DamageMultiplier) : 1;
  const [mult, setMult] = useState<DamageMultiplier>(initialMult);
  const [damage, setDamage] = useState(String(applyMultiplier(a.damage_total, initialMult)));
  const dmg = Number(damage);
  const dmgValid = damage !== "" && Number.isInteger(dmg) && dmg >= 0;
  const suggestion = a.suggested_hit == null ? null : a.suggested_hit;

  const resolve = async (outcome: "hit" | "miss" | "cancel") => {
    const res = await run(() => resolveAttack(campaignId, a.id, { outcome, damage: outcome === "hit" ? dmg : undefined }));
    if (res?.ok && res.data?.notes.length) setNotes(res.data.notes);
  };

  return (
    <div className="rounded-xl border-2 border-gold/60 bg-gold/5 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {attacker?.name ?? "?"} → {target?.name ?? "?"}
          </p>
          <p className="truncate text-xs text-text-muted">
            {a.attack_name}
            {a.mode === "advantage" ? " · vantaggio" : a.mode === "disadvantage" ? " · svantaggio" : ""}
            {a.long_range ? " · gittata lunga" : ""}
            {a.manual ? " · dadi fisici" : ""}
            {a.slot_level ? ` · slot ${a.slot_level}°` : ""}
            {a.condition ? ` · ${conditionLabel(a.condition)} se colpisce` : ""}
          </p>
        </div>
        {a.critical ? <span className="shrink-0 rounded-md bg-danger px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Critico</span> : null}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <div className="rounded-lg bg-surface-2/70 px-2 py-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Per colpire</p>
          <p>
            <span className="font-mono text-lg font-bold">{a.to_hit_total}</span>
            <span className="text-xs text-text-muted"> (d20: {a.to_hit_natural ?? "?"})</span>
          </p>
          <p className="text-xs">
            contro CA <span className="font-semibold">{a.target_ac ?? "?"}</span>
            {suggestion == null ? null : (
              <span className={cn("ml-1 font-semibold", suggestion ? "text-success" : "text-danger")}>
                → {suggestion ? "colpisce" : "manca"}
              </span>
            )}
          </p>
        </div>
        <div className="rounded-lg bg-surface-2/70 px-2 py-1.5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">Danni tirati</p>
          <p>
            <span className="font-mono text-lg font-bold">{a.damage_total}</span>
            <span className="text-xs text-text-muted"> ({a.damage_formula})</span>
          </p>
          <p className="truncate text-xs">{a.damage_type || "tipo non indicato"}</p>
        </div>
      </div>

      <div className="mt-2 flex items-end gap-2">
        <label className="min-w-0 flex-1 text-xs text-text-muted">
          Difese
          <Select
            value={String(mult)}
            onChange={(e) => {
              const m = Number(e.target.value) as DamageMultiplier;
              setMult(m);
              setDamage(String(applyMultiplier(a.damage_total, m)));
            }}
            className="mt-1"
          >
            {MULTS.map((m) => (
              <option key={m.v} value={m.v}>
                {DEFENSE_LABEL[m.v]}
              </option>
            ))}
          </Select>
        </label>
        <label className="w-24 shrink-0 text-xs text-text-muted">
          Danni
          <Input
            inputMode="numeric"
            value={damage}
            onChange={(e) => setDamage(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
            className="mt-1 text-center font-mono"
          />
        </label>
      </div>

      <div className="mt-3 flex gap-2">
        <Button type="button" className="flex-1" disabled={busy || !dmgValid} onClick={() => void resolve("hit")}>
          Colpito ({dmgValid ? dmg : "?"})
        </Button>
        <Button type="button" variant="secondary" className="flex-1" disabled={busy} onClick={() => void resolve("miss")}>
          Mancato
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          title="L'attacco non conta e viene restituito al giocatore"
          onClick={() => window.confirm("Annullare l'attacco? Il giocatore potrà rifarlo.") && void resolve("cancel")}
        >
          Annulla
        </Button>
      </div>
    </div>
  );
}
