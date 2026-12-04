// Aree d'effetto (Fase E): forme sulla mappa, caselle coperte con la regola
// della griglia (una casella è nell'area se è coperta almeno per metà; una
// creatura è colpita se lo è almeno una delle sue caselle), muri che fermano
// l'effetto, lettura delle azioni dei mostri SRD. Codice puro: lo usano
// telefono e DM per l'anteprima e il server per il calcolo vero.

import type { MapWall } from "@/lib/db/types";
import { movementBlocked, type Point } from "@/lib/maps/geometry";
import { parseFormula, formatFormula } from "@/lib/dice";
import type { Ability } from "@/lib/rules/dnd5e/core";
import type { TokenBox } from "./attack";

export const AREA_SHAPES = ["sphere", "cylinder", "cone", "line", "cube", "emanation"] as const;
export type AreaShape = (typeof AREA_SHAPES)[number];

export const AREA_SHAPE_LABEL: Record<AreaShape, string> = {
  sphere: "Sfera",
  cylinder: "Cilindro",
  cone: "Cono",
  line: "Linea",
  cube: "Cubo",
  emanation: "Emanazione",
};

/** Dimensione principale di ciascuna forma (per le etichette dei campi). */
export const AREA_SIZE_LABEL: Record<AreaShape, string> = {
  sphere: "Raggio",
  cylinder: "Raggio",
  cone: "Lunghezza",
  line: "Lunghezza",
  cube: "Lato",
  emanation: "Distanza",
};

export interface AreaGrid {
  grid_size: number;
  grid_offset_x: number;
  grid_offset_y: number;
}

/** Ciò che serve per piazzare un'area (in metri). */
export interface AreaSpecLite {
  shape: AreaShape;
  /** Raggio, lunghezza, lato o distanza, in metri. */
  size: number;
  /** Larghezza della linea, in metri. */
  width: number;
  /** Gittata in metri: 0 = parte da chi la crea. */
  range: number;
}

/** Area piazzata, in pixel della mappa. */
export interface AreaGeometry {
  shape: AreaShape;
  origin: Point;
  /** Direzione in radianti (coni, linee, cubi davanti a sé). */
  angle: number;
  size: number;
  width: number;
  /** Cubo piazzato a distanza: quadrato allineato alla griglia con centro in origin. */
  aligned?: boolean;
  /** Emanazione: ingombro di chi la crea (centro e metà lato). */
  box?: { x: number; y: number; half: number };
}

/** L'area parte sempre da chi la crea (non si sceglie un punto a distanza). */
export function fromCaster(spec: Pick<AreaSpecLite, "shape" | "range">) {
  return spec.shape === "emanation" || spec.shape === "cone" || spec.shape === "line" || spec.range <= 0;
}

/** Il tocco/clic serve per orientare (coni, linee…) e non per scegliere un punto. */
export function isDirectional(spec: Pick<AreaSpecLite, "shape" | "range">) {
  return spec.shape === "cone" || spec.shape === "line" || (spec.shape === "cube" && spec.range <= 0);
}

function intersection(p: Point, grid: AreaGrid): Point {
  const g = grid.grid_size;
  return {
    x: Math.round((p.x - grid.grid_offset_x) / g) * g + grid.grid_offset_x,
    y: Math.round((p.y - grid.grid_offset_y) / g) * g + grid.grid_offset_y,
  };
}

/** Punto sul bordo dell'ingombro (quadrato) di una pedina nella direzione data. */
function edgePoint(box: TokenBox, angle: number, grid: AreaGrid): Point {
  const half = (box.size * grid.grid_size) / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = half / Math.max(Math.abs(c), Math.abs(s), 1e-9);
  return { x: box.x + c * t, y: box.y + s * t };
}

/**
 * Piazza un'area: `aim` è il punto toccato (centro per sfere e cilindri,
 * direzione per coni e linee). `caster` = pedina di chi la crea (può mancare
 * per le aree del DM senza creatura: allora l'origine è il punto toccato).
 */
export function placeArea(
  spec: AreaSpecLite,
  caster: TokenBox | null,
  aim: Point,
  grid: AreaGrid,
  metresPerCell: number,
): AreaGeometry {
  const px = (m: number) => (Math.max(0, m) / metresPerCell) * grid.grid_size;
  const size = px(spec.size);
  const width = px(spec.width || 1.5);

  if (spec.shape === "emanation" && caster) {
    return { shape: "emanation", origin: { x: caster.x, y: caster.y }, angle: 0, size, width, box: { x: caster.x, y: caster.y, half: (caster.size * grid.grid_size) / 2 } };
  }
  if (isDirectional(spec) && caster) {
    const angle = Math.atan2(aim.y - caster.y, aim.x - caster.x) || 0;
    return { shape: spec.shape, origin: edgePoint(caster, angle, grid), angle, size, width };
  }
  if (spec.shape === "cube") {
    // Cubo a distanza: allineato alla griglia, agganciato in modo da coprire caselle intere.
    const cells = Math.max(1, Math.round(size / grid.grid_size));
    const g = grid.grid_size;
    const offset = cells % 2 === 1 ? g / 2 : 0;
    const origin = {
      x: Math.round((aim.x - grid.grid_offset_x - offset) / g) * g + grid.grid_offset_x + offset,
      y: Math.round((aim.y - grid.grid_offset_y - offset) / g) * g + grid.grid_offset_y + offset,
    };
    return { shape: "cube", origin, angle: 0, size: cells * g, width, aligned: true };
  }
  if ((spec.shape === "sphere" || spec.shape === "cylinder") && spec.range <= 0 && caster) {
    return { shape: spec.shape, origin: { x: caster.x, y: caster.y }, angle: 0, size, width };
  }
  // Sfere e cilindri: il punto d'origine è un'intersezione della griglia.
  return { shape: spec.shape, origin: intersection(aim, grid), angle: 0, size, width };
}

/** Il punto è dentro la forma? */
export function containsPoint(a: AreaGeometry, p: Point): boolean {
  const dx = p.x - a.origin.x;
  const dy = p.y - a.origin.y;
  switch (a.shape) {
    case "sphere":
    case "cylinder":
      return dx * dx + dy * dy <= a.size * a.size;
    case "emanation": {
      const b = a.box ?? { x: a.origin.x, y: a.origin.y, half: 0 };
      const ex = Math.max(0, Math.abs(p.x - b.x) - b.half);
      const ey = Math.max(0, Math.abs(p.y - b.y) - b.half);
      return ex * ex + ey * ey <= a.size * a.size;
    }
    case "cube":
    case "line":
    case "cone": {
      if (a.shape === "cube" && a.aligned) return Math.abs(dx) <= a.size / 2 && Math.abs(dy) <= a.size / 2;
      // Cubo davanti a sé = come una linea larga quanto il lato.
      const c = Math.cos(a.angle);
      const s = Math.sin(a.angle);
      const along = dx * c + dy * s;
      const perp = Math.abs(-dx * s + dy * c);
      if (along < 0 || along > a.size) return false;
      if (a.shape === "cone") return perp <= along / 2;
      const w = a.shape === "line" ? a.width : a.size;
      return perp <= w / 2;
    }
  }
}

/** Rettangolo che contiene la forma (pixel). */
function bounds(a: AreaGeometry) {
  const r = a.shape === "emanation" ? a.size + (a.box?.half ?? 0) : a.shape === "cube" && a.aligned ? a.size / 2 : a.size + a.width;
  return { minX: a.origin.x - r, maxX: a.origin.x + r, minY: a.origin.y - r, maxY: a.origin.y + r };
}

const SAMPLES = 4;

export interface Cell {
  col: number;
  row: number;
}

/**
 * Caselle nell'area: coperte almeno per metà (campionamento 4×4) e raggiungibili
 * dall'origine senza attraversare muri che bloccano il movimento (copertura totale).
 */
export function areaCells(a: AreaGeometry, grid: AreaGrid, walls: MapWall[] = []): Cell[] {
  const g = grid.grid_size;
  const b = bounds(a);
  const c0 = Math.floor((b.minX - grid.grid_offset_x) / g);
  const c1 = Math.floor((b.maxX - grid.grid_offset_x) / g);
  const r0 = Math.floor((b.minY - grid.grid_offset_y) / g);
  const r1 = Math.floor((b.maxY - grid.grid_offset_y) / g);
  const out: Cell[] = [];
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const x0 = grid.grid_offset_x + col * g;
      const y0 = grid.grid_offset_y + row * g;
      let inside = 0;
      for (let i = 0; i < SAMPLES; i++) {
        for (let j = 0; j < SAMPLES; j++) {
          if (containsPoint(a, { x: x0 + ((i + 0.5) / SAMPLES) * g, y: y0 + ((j + 0.5) / SAMPLES) * g })) inside++;
        }
      }
      if (inside * 2 < SAMPLES * SAMPLES) continue;
      if (walls.length) {
        const center = { x: x0 + g / 2, y: y0 + g / 2 };
        // Si parte un soffio dentro la casella, per non "toccare" un muro su cui sta l'origine.
        const len = Math.hypot(center.x - a.origin.x, center.y - a.origin.y) || 1;
        const start = { x: a.origin.x + ((center.x - a.origin.x) / len) * 0.5, y: a.origin.y + ((center.y - a.origin.y) / len) * 0.5 };
        if (movementBlocked(start, center, walls)) continue;
      }
      out.push({ col, row });
    }
  }
  return out;
}

/** Caselle occupate da una pedina. */
export function tokenCells(t: TokenBox, grid: AreaGrid): Cell[] {
  const g = grid.grid_size;
  const half = (Math.max(t.size, 0.5) * g) / 2;
  const c0 = Math.floor((t.x - half - grid.grid_offset_x) / g + 0.01);
  const c1 = Math.ceil((t.x + half - grid.grid_offset_x) / g - 0.01) - 1;
  const r0 = Math.floor((t.y - half - grid.grid_offset_y) / g + 0.01);
  const r1 = Math.ceil((t.y + half - grid.grid_offset_y) / g - 0.01) - 1;
  const out: Cell[] = [];
  for (let row = r0; row <= Math.max(r0, r1); row++) for (let col = c0; col <= Math.max(c0, c1); col++) out.push({ col, row });
  return out;
}

/** Pedine colpite: almeno una delle loro caselle è nell'area. */
export function affectedTokens<T extends TokenBox & { id: string }>(cells: Cell[], tokens: T[], grid: AreaGrid): T[] {
  const set = new Set(cells.map((c) => `${c.col},${c.row}`));
  return tokens.filter((t) => tokenCells(t, grid).some((c) => set.has(`${c.col},${c.row}`)));
}

/** Distanza in caselle dal bordo della pedina al punto (per la gittata). */
export function distanceToPointCells(box: TokenBox, p: Point, gridSize: number) {
  const half = (box.size * gridSize) / 2;
  const gx = Math.max(0, Math.abs(p.x - box.x) - half) / gridSize;
  const gy = Math.max(0, Math.abs(p.y - box.y) - half) / gridSize;
  return Math.max(gx, gy);
}

// ---------------------------------------------------------------------------
// danni
// ---------------------------------------------------------------------------

/** Moltiplica il numero dei dadi (es. trucchetti al 5°, 11°, 17° livello). */
export function multiplyDice(formula: string, factor: number) {
  const p = parseFormula(formula);
  return formatFormula({ terms: p.terms.map((t) => (t.type === "dice" ? { ...t, count: t.count * factor, keep: undefined } : t)) });
}

/** Moltiplica dadi e costanti: "1d4+1" ×3 → "3d4+3" (dardi, cure con valore fisso). */
export function scaleFormula(formula: string, factor: number) {
  const p = parseFormula(formula);
  return formatFormula({
    terms: p.terms.map((t) => (t.type === "dice" ? { ...t, count: t.count * factor, keep: undefined } : { ...t, value: t.value * factor })),
  });
}

/** Livello del personaggio → moltiplicatore dei dadi dei trucchetti. */
export function cantripTier(level: number) {
  return level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1;
}

/** Danni dell'area: base, più i dadi per ogni livello di slot sopra quello dell'incantesimo. */
export function areaDamageFormula(input: { damage: string; upcastDice?: string; levelsAbove?: number; cantripFactor?: number }) {
  let f = input.cantripFactor && input.cantripFactor > 1 ? multiplyDice(input.damage, input.cantripFactor) : input.damage;
  const extra = (input.upcastDice ?? "").trim();
  const n = input.levelsAbove ?? 0;
  if (extra && n > 0) f = `${f}+${scaleFormula(extra, n)}`;
  return formatFormula(parseFormula(f));
}

/** Danni a un bersaglio: fallito = pieni, riuscito = metà o niente; poi resistenze. */
export function areaDamageFor(total: number, saved: boolean | null, onSave: "half" | "none", multiplier: number) {
  const base = saved ? (onSave === "half" ? Math.floor(total / 2) : 0) : total;
  return Math.floor(base * multiplier);
}

// ---------------------------------------------------------------------------
// azioni dei mostri SRD ("Dexterity Saving Throw: DC 18, each creature in a …")
// ---------------------------------------------------------------------------

export const ABILITY_EN: Record<string, Ability> = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

export const DAMAGE_EN: Record<string, string> = {
  bludgeoning: "contundente",
  piercing: "perforante",
  slashing: "tagliente",
  acid: "acido",
  cold: "freddo",
  fire: "fuoco",
  force: "forza",
  lightning: "fulmine",
  necrotic: "necrotico",
  poison: "veleno",
  psychic: "psichico",
  radiant: "radioso",
  thunder: "tuono",
};

export interface ParsedAreaAction {
  shape: AreaShape;
  size: number;
  width: number;
  save: Ability;
  dc: number;
  damage: string;
  damageType: string;
  onSave: "half" | "none";
}

export const ft = (n: string | number) => Math.round(Number(n) * 0.3 * 10) / 10;

/** Legge un'azione ad area di un blocco SRD (testo inglese). null se non è un'area con danni. */
export function parseAreaAction(text: string): ParsedAreaAction | null {
  const save = text.match(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC\s*(\d+)/i);
  if (!save) return null;
  const line = text.match(/(\d+)-foot-long,\s*(\d+)-foot-wide\s+Line/i);
  const shaped = text.match(/(\d+)-foot(?:-radius)?\s+(Cone|Sphere|Cube|Emanation|Cylinder)/i);
  const damage = text.match(/Failure:\s*\d+\s*\(([^)]+)\)\s*([A-Za-z]+)\s+damage/i);
  if (!damage || (!line && !shaped)) return null;
  let formula: string;
  try {
    formula = formatFormula(parseFormula(damage[1].replace(/\s+/g, "")));
  } catch {
    return null;
  }
  return {
    shape: line ? "line" : (shaped![2].toLowerCase() as AreaShape),
    size: line ? ft(line[1]) : ft(shaped![1]),
    width: line ? ft(line[2]) : 1.5,
    save: ABILITY_EN[save[1].toLowerCase()],
    dc: Number(save[2]),
    damage: formula,
    damageType: DAMAGE_EN[damage[2].toLowerCase()] ?? "",
    onSave: /Success:\s*Half damage/i.test(text) ? "half" : "none",
  };
}
