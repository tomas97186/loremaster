// Regole del combattimento a turni (pure: niente React né DB, testate con Vitest).

import { DAMAGE_TYPES } from "@/lib/rules/dnd5e/core";
import type { Point } from "@/lib/maps/geometry";

// ---------------------------------------------------------------------------
// ordine d'iniziativa e turni
// ---------------------------------------------------------------------------

export interface TurnMember {
  id: string;
  /** Stessa chiave = stesso turno (es. tre goblin raggruppati). */
  turn_key: string;
  initiative: number | null;
  initiative_bonus: number;
  tiebreak: number;
  defeated: boolean;
}

export interface Turn<T extends TurnMember = TurnMember> {
  key: string;
  members: T[];
  initiative: number | null;
  initiativeBonus: number;
  tiebreak: number;
}

/**
 * Raggruppa i partecipanti in turni e li ordina: iniziativa più alta prima
 * (chi non l'ha ancora tirata va in fondo); a parità l'ordine scelto dal DM
 * (tiebreak, 0 = nessuna scelta), poi il bonus più alto, infine la chiave.
 */
export function buildTurns<T extends TurnMember>(members: T[]): Turn<T>[] {
  const byKey = new Map<string, T[]>();
  for (const m of members) {
    const list = byKey.get(m.turn_key);
    if (list) list.push(m);
    else byKey.set(m.turn_key, [m]);
  }
  const turns: Turn<T>[] = [...byKey.entries()].map(([key, ms]) => {
    const inits = ms.map((m) => m.initiative).filter((n): n is number => n != null);
    return {
      key,
      members: ms,
      initiative: inits.length ? Math.max(...inits) : null,
      initiativeBonus: Math.max(...ms.map((m) => m.initiative_bonus)),
      tiebreak: Math.min(...ms.map((m) => m.tiebreak)),
    };
  });
  return turns.sort(compareTurns);
}

export function compareTurns(a: Turn, b: Turn) {
  if (a.initiative == null && b.initiative != null) return 1;
  if (b.initiative == null && a.initiative != null) return -1;
  if (a.initiative != null && b.initiative != null && a.initiative !== b.initiative) return b.initiative - a.initiative;
  if (a.tiebreak !== b.tiebreak) return a.tiebreak - b.tiebreak;
  if (a.initiativeBonus !== b.initiativeBonus) return b.initiativeBonus - a.initiativeBonus;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Un turno si salta quando tutti i suoi partecipanti sono sconfitti. */
export function isSkipped(turn: Turn) {
  return turn.members.every((m) => m.defeated);
}

export interface TurnPointer {
  round: number;
  current: string | null;
}

/**
 * Turno successivo, saltando i turni sconfitti. Dopo l'ultimo si torna al
 * primo e il round cresce. Senza turno attuale si parte dal primo (round ≥ 1).
 * Se nessuno può agire il puntatore resta com'è.
 */
export function nextTurn(turns: Turn[], ptr: TurnPointer): TurnPointer & { wrapped: boolean } {
  const playable = turns.filter((t) => !isSkipped(t));
  if (playable.length === 0) return { ...ptr, wrapped: false };
  if (ptr.current == null) return { round: Math.max(1, ptr.round), current: playable[0].key, wrapped: false };

  const idx = turns.findIndex((t) => t.key === ptr.current);
  if (idx === -1) return { round: Math.max(1, ptr.round), current: playable[0].key, wrapped: false };
  for (let i = idx + 1; i < turns.length; i++) {
    if (!isSkipped(turns[i])) return { round: ptr.round, current: turns[i].key, wrapped: false };
  }
  return { round: ptr.round + 1, current: playable[0].key, wrapped: true };
}

/** Turno precedente (per correggere un "successivo" di troppo). Non torna prima del round 1. */
export function previousTurn(turns: Turn[], ptr: TurnPointer): TurnPointer {
  const playable = turns.filter((t) => !isSkipped(t));
  if (playable.length === 0 || ptr.current == null) return ptr;
  const idx = turns.findIndex((t) => t.key === ptr.current);
  for (let i = idx - 1; i >= 0; i--) {
    if (!isSkipped(turns[i])) return { round: ptr.round, current: turns[i].key };
  }
  if (ptr.round <= 1) return ptr;
  return { round: ptr.round - 1, current: playable[playable.length - 1].key };
}

/**
 * Tiebreak per spostare un turno di un posto tra quelli con la stessa
 * iniziativa. Restituisce i nuovi valori per chiave, o null se non si può.
 */
export function swapTiebreak(turns: Turn[], key: string, dir: -1 | 1): Map<string, number> | null {
  const idx = turns.findIndex((t) => t.key === key);
  const other = turns[idx + dir];
  if (idx === -1 || !other) return null;
  const me = turns[idx];
  if (me.initiative !== other.initiative) return null;
  // Riassegna i tiebreak a tutto il gruppo con questa iniziativa, nell'ordine nuovo.
  const tied = turns.filter((t) => t.initiative === me.initiative);
  const order = tied.map((t) => t.key);
  const i = order.indexOf(key);
  const j = i + dir;
  [order[i], order[j]] = [order[j], order[i]];
  const out = new Map<string, number>();
  order.forEach((k, n) => out.set(k, n + 1));
  return out;
}

// ---------------------------------------------------------------------------
// movimento
// ---------------------------------------------------------------------------

/** Condizioni che portano la velocità a 0 (SRD 5.2). */
export const SPEED_ZERO_CONDITIONS = ["grappled", "restrained", "paralyzed", "petrified", "stunned", "unconscious"];

/** Costo in caselle di uno spostamento in linea retta (5e: ogni passo in diagonale vale 1). */
export function moveCostCells(from: Point, to: Point, gridSize: number) {
  const dx = Math.abs(to.x - from.x) / gridSize;
  const dy = Math.abs(to.y - from.y) / gridSize;
  return Math.round(Math.max(dx, dy) * 2) / 2;
}

/** Movimento totale del turno: velocità (doppia con Scatto), zero se una condizione lo impedisce. */
export function movementBudget(input: { speed: number; dashed: boolean; conditions: readonly string[] }) {
  if (input.conditions.some((c) => SPEED_ZERO_CONDITIONS.includes(c))) return 0;
  return Math.max(0, input.speed) * (input.dashed ? 2 : 1);
}

export function movementLeft(input: { speed: number; dashed: boolean; conditions: readonly string[]; used: number }) {
  return Math.max(0, movementBudget(input) - input.used);
}

// ---------------------------------------------------------------------------
// danni: resistenze, vulnerabilità, immunità
// ---------------------------------------------------------------------------

export type DamageType = (typeof DAMAGE_TYPES)[number];

/** Parole che indicano un tipo di danno nei blocchi (SRD in inglese o testo homebrew in italiano). */
const DAMAGE_WORDS: Record<DamageType, string[]> = {
  contundente: ["bludgeoning", "contundent"],
  perforante: ["piercing", "perforant"],
  tagliente: ["slashing", "taglient"],
  acido: ["acid", "acido"],
  freddo: ["cold", "freddo"],
  fuoco: ["fire", "fuoco"],
  forza: ["force", "forza"],
  fulmine: ["lightning", "fulmin", "elettric"],
  necrotico: ["necrotic", "necrotic"],
  veleno: ["poison", "velen"],
  psichico: ["psychic", "psichic"],
  radioso: ["radiant", "radios"],
  tuono: ["thunder", "tuono"],
};

/** 0 = immune, 0.5 = resistente, 2 = vulnerabile, 1 = normale. */
export type DamageMultiplier = 0 | 0.5 | 1 | 2;

function mentions(text: string, type: DamageType) {
  const t = text.toLowerCase();
  return DAMAGE_WORDS[type].some((w) => t.includes(w));
}

/** Moltiplicatore suggerito dal blocco statistiche (il DM può sempre cambiarlo). */
export function damageMultiplier(
  defenses: { vulnerabilities?: string; resistances?: string; immunities?: string },
  type: DamageType | null | undefined,
): DamageMultiplier {
  if (!type) return 1;
  if (defenses.immunities && mentions(defenses.immunities, type)) return 0;
  if (defenses.resistances && mentions(defenses.resistances, type)) return 0.5;
  if (defenses.vulnerabilities && mentions(defenses.vulnerabilities, type)) return 2;
  return 1;
}

/** Danni dopo il moltiplicatore (la resistenza arrotonda per difetto). */
export function applyMultiplier(amount: number, mult: DamageMultiplier) {
  return Math.floor(Math.max(0, amount) * mult);
}

/** CD del tiro salvezza di Costituzione per mantenere la concentrazione (max 30). */
export function concentrationDc(damage: number) {
  return Math.min(30, Math.max(10, Math.floor(damage / 2)));
}

// ---------------------------------------------------------------------------
// durata delle condizioni
// ---------------------------------------------------------------------------

export interface ConditionTimer {
  key: string;
  /** Round rimanenti; scala di 1 alla fine di ogni turno della creatura. */
  rounds: number;
}

/** Fine del turno della creatura: scala le durate e restituisce le condizioni scadute. */
export function tickTimers(timers: ConditionTimer[]): { timers: ConditionTimer[]; expired: string[] } {
  const next: ConditionTimer[] = [];
  const expired: string[] = [];
  for (const t of timers) {
    const rounds = t.rounds - 1;
    if (rounds <= 0) expired.push(t.key);
    else next.push({ key: t.key, rounds });
  }
  return { timers: next, expired };
}

export function readTimers(raw: unknown): ConditionTimer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is { key: string; rounds: number } => !!t && typeof t.key === "string" && Number.isFinite(t.rounds))
    .map((t) => ({ key: t.key, rounds: Math.max(1, Math.floor(t.rounds)) }));
}
