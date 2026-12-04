// Regole pure degli attacchi (Fase D): distanza tra pedine, portata e gittata,
// vantaggio/svantaggio, esito suggerito. Usate dal telefono (bersagli validi)
// e dal server (che rifà sempre i controlli).

import type { RollMode } from "@/lib/dice";
import type { DistanceUnit } from "@/lib/maps/scale";

export interface TokenBox {
  /** Centro della pedina, in pixel. */
  x: number;
  y: number;
  /** Lato in caselle. */
  size: number;
}

/**
 * Distanza tra due pedine in caselle, misurata da bordo a bordo con la regola
 * 5e (ogni passo in diagonale vale 1): pedine adiacenti = 1 casella.
 */
export function tokenDistanceCells(a: TokenBox, b: TokenBox, gridSize: number) {
  const half = (a.size + b.size) / 2;
  const gapX = Math.max(0, Math.abs(a.x - b.x) / gridSize - half);
  const gapY = Math.max(0, Math.abs(a.y - b.y) / gridSize - half);
  return Math.round(Math.max(gapX, gapY)) + 1;
}

/** Metri di una casella (le gittate della scheda sono in metri; 5 piedi = 1,5 m). */
export function cellMetres(scale: { distance: number; units: DistanceUnit }) {
  return scale.units === "ft" ? scale.distance * 0.3 : scale.distance;
}

export interface AttackRange {
  kind: "melee" | "ranged";
  reach: number | null;
  rangeNormal: number | null;
  rangeLong: number | null;
}

export type RangeCheck = "normal" | "long" | "out";

const EPS = 1e-6;

/** Il bersaglio è in portata/gittata? A gittata lunga si attacca con svantaggio. */
export function checkRange(attack: AttackRange, distanceMetres: number): RangeCheck {
  if (attack.kind === "melee") return distanceMetres <= (attack.reach ?? 1.5) + EPS ? "normal" : "out";
  const normal = attack.rangeNormal ?? 0;
  const long = Math.max(normal, attack.rangeLong ?? 0);
  if (distanceMetres <= normal + EPS) return "normal";
  if (distanceMetres <= long + EPS) return "long";
  return "out";
}

/** "Mischia 1,5 m", "Distanza 24/96 m" */
export function rangeLabel(attack: AttackRange) {
  const n = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
  if (attack.kind === "melee") return `Mischia ${n(attack.reach ?? 1.5)} m`;
  if (attack.rangeNormal == null) return "Distanza (gittata non impostata)";
  return `Distanza ${n(attack.rangeNormal)}${attack.rangeLong ? `/${n(attack.rangeLong)}` : ""} m`;
}

/** Vantaggio e svantaggio si annullano (5e), qualunque sia il numero di fonti. */
export function combineMode(chosen: RollMode, autoDisadvantage: boolean): RollMode {
  if (!autoDisadvantage) return chosen;
  return chosen === "advantage" ? "normal" : "disadvantage";
}

/** Esito suggerito al DM: 20 naturale colpisce, 1 naturale manca, altrimenti tiro contro CA. */
export function suggestHit(input: { total: number; natural: number | null; ac: number | null }): boolean | null {
  if (input.natural === 20) return true;
  if (input.natural === 1) return false;
  if (input.ac == null) return null;
  return input.total >= input.ac;
}

/** Attacchi rimasti nell'Azione di Attacco del turno. */
export function attacksLeft(input: { perAction: number; used: number; actionUsed: boolean }) {
  // Azione già spesa per altro (es. Scatto segnato a mano) e nessun attacco fatto.
  if (input.actionUsed && input.used === 0) return 0;
  return Math.max(0, input.perAction - input.used);
}
