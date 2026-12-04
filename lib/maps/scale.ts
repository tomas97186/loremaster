// Scala della mappa (quanto vale una casella) e misura delle distanze.

import type { GameMap } from "@/lib/db/types";
import type { Point } from "./geometry";

export type DistanceUnit = "m" | "ft";

export interface MapScale {
  distance: number;
  units: DistanceUnit;
}

export const DEFAULT_SCALE: MapScale = { distance: 1.5, units: "m" };

export const UNIT_LABELS: Record<DistanceUnit, string> = { m: "metri", ft: "piedi" };

export function asUnit(value: string | null | undefined): DistanceUnit {
  return value === "ft" ? "ft" : "m";
}

/** Scala effettiva: quella della mappa se impostata, altrimenti quella della campagna. */
export function effectiveScale(
  map: Pick<GameMap, "grid_distance" | "grid_units">,
  campaign: MapScale,
): MapScale {
  return {
    distance: map.grid_distance ?? campaign.distance,
    units: map.grid_units ? asUnit(map.grid_units) : campaign.units,
  };
}

const fmt = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

/** "4,5 m", "15 ft" */
export function formatDistance(value: number, units: DistanceUnit) {
  return `${fmt.format(Math.round(value * 100) / 100)} ${units}`;
}

export function formatNumber(value: number) {
  return fmt.format(Math.round(value * 100) / 100);
}

type Grid = Pick<GameMap, "grid_size" | "grid_offset_x" | "grid_offset_y">;

/** Casella (colonna, riga) che contiene il punto. */
export function cellAt(p: Point, grid: Grid) {
  return {
    col: Math.floor((p.x - grid.grid_offset_x) / grid.grid_size),
    row: Math.floor((p.y - grid.grid_offset_y) / grid.grid_size),
  };
}

export function cellCenter(cell: { col: number; row: number }, grid: Grid): Point {
  return {
    x: grid.grid_offset_x + (cell.col + 0.5) * grid.grid_size,
    y: grid.grid_offset_y + (cell.row + 0.5) * grid.grid_size,
  };
}

/**
 * Distanza in caselle tra un token e una casella, con la regola standard di D&D 5e:
 * ogni passo in diagonale vale una casella. Per i token grandi si conta dal
 * bordo più vicino dello spazio che occupano.
 */
export function cellsFromToken(
  token: { x: number; y: number; size: number },
  target: { col: number; row: number },
  grid: Grid,
) {
  const span = Math.max(1, Math.round(token.size));
  const g = grid.grid_size;
  const left = Math.round((token.x - grid.grid_offset_x) / g - span / 2);
  const top = Math.round((token.y - grid.grid_offset_y) / g - span / 2);
  const right = left + span - 1;
  const bottom = top + span - 1;
  const dx = target.col < left ? left - target.col : target.col > right ? target.col - right : 0;
  const dy = target.row < top ? top - target.row : target.row > bottom ? target.row - bottom : 0;
  return Math.max(dx, dy);
}
