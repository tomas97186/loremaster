// Nebbia esplorata: griglia di bit sopra la scena (1 = zona vista almeno una volta).
// Usata sul server per aggiornarla e sul client per disegnarla. Isomorfa (atob/btoa).

import type { FogMask, GameMap } from "@/lib/db/types";
import { pointInPolygon, type VisionArea } from "./geometry";

/** Al massimo ~250k celle, così la maschera resta sotto i 32 KB. */
const MAX_CELLS = 250_000;

export function fogCellSize(map: Pick<GameMap, "width" | "height" | "grid_size">) {
  const byGrid = map.grid_size / 4;
  const byBudget = Math.sqrt((map.width * map.height) / MAX_CELLS);
  return Math.max(4, byGrid, byBudget);
}

export interface FogBits {
  cell: number;
  cols: number;
  rows: number;
  bits: Uint8Array;
}

export function emptyFog(map: Pick<GameMap, "width" | "height" | "grid_size">): FogBits {
  const cell = fogCellSize(map);
  const cols = Math.ceil(map.width / cell);
  const rows = Math.ceil(map.height / cell);
  return { cell, cols, rows, bits: new Uint8Array(Math.ceil((cols * rows) / 8)) };
}

export function decodeFog(mask: FogMask | null): FogBits | null {
  if (!mask) return null;
  const bin = atob(mask.data);
  const bits = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bits[i] = bin.charCodeAt(i);
  return { cell: mask.cell, cols: mask.cols, rows: mask.rows, bits };
}

export function encodeFog(fog: FogBits): FogMask {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < fog.bits.length; i += CHUNK) {
    bin += String.fromCharCode(...fog.bits.subarray(i, i + CHUNK));
  }
  return { cell: fog.cell, cols: fog.cols, rows: fog.rows, data: btoa(bin) };
}

/** La maschera salvata è ancora valida per la mappa (dimensioni/griglia invariate)? */
export function fogMatches(fog: FogBits | null, map: Pick<GameMap, "width" | "height" | "grid_size">): fog is FogBits {
  if (!fog) return false;
  const fresh = emptyFog(map);
  return fog.cols === fresh.cols && fog.rows === fresh.rows && Math.abs(fog.cell - fresh.cell) < 1e-6;
}

export function fogGet(fog: FogBits, col: number, row: number) {
  const i = row * fog.cols + col;
  return (fog.bits[i >> 3] & (1 << (i & 7))) !== 0;
}

/** Segna come esplorate le celle il cui centro cade in un'area visibile. Restituisce true se è cambiato qualcosa. */
export function revealFog(fog: FogBits, areas: VisionArea[]) {
  let changed = false;
  const { cell, cols, rows, bits } = fog;
  for (const a of areas) {
    if (a.polygon.length < 3 || a.radius <= 0) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of a.polygon) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (Number.isFinite(a.radius)) {
      minX = Math.max(minX, a.origin.x - a.radius);
      minY = Math.max(minY, a.origin.y - a.radius);
      maxX = Math.min(maxX, a.origin.x + a.radius);
      maxY = Math.min(maxY, a.origin.y + a.radius);
    }
    const c0 = Math.max(0, Math.floor(minX / cell));
    const r0 = Math.max(0, Math.floor(minY / cell));
    const c1 = Math.min(cols - 1, Math.floor(maxX / cell));
    const r1 = Math.min(rows - 1, Math.floor(maxY / cell));
    const r2 = a.radius * a.radius;
    for (let r = r0; r <= r1; r++) {
      const y = (r + 0.5) * cell;
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        const byte = i >> 3;
        const bit = 1 << (i & 7);
        if (bits[byte] & bit) continue;
        const x = (c + 0.5) * cell;
        const dx = x - a.origin.x;
        const dy = y - a.origin.y;
        if (dx * dx + dy * dy > r2) continue;
        if (!pointInPolygon({ x, y }, a.polygon)) continue;
        bits[byte] |= bit;
        changed = true;
      }
    }
  }
  return changed;
}
