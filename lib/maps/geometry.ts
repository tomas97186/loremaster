// Geometria pura per le mappe tattiche: nessuna dipendenza da React o DOM,
// così è testabile da sola e riutilizzabile (es. futura vista giocatori).

import type { MapWall, MapToken, GameMap } from "@/lib/db/types";

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  a: Point;
  b: Point;
}

/** Il muro blocca la linea di vista? */
export function blocksSight(wall: MapWall): boolean {
  switch (wall.kind) {
    case "wall":
      return true;
    case "door":
    case "secret":
      return wall.doorState !== "open";
    case "window":
    case "invisible":
      return false;
  }
}

/** Il muro blocca il movimento? */
export function blocksMove(wall: MapWall): boolean {
  if (wall.kind === "door" || wall.kind === "secret") return wall.doorState !== "open";
  return true;
}

export function isDoor(wall: MapWall) {
  return wall.kind === "door" || wall.kind === "secret";
}

export function distance(p: Point, q: Point) {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** Distanza di un punto da un segmento. */
export function distanceToSegment(p: Point, s: Segment) {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, s.a);
  const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / len2));
  return Math.hypot(p.x - (s.a.x + t * dx), p.y - (s.a.y + t * dy));
}

export function midpoint(s: Segment): Point {
  return { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 };
}

/**
 * Intersezione raggio (origin + t·dir, t ≥ 0) / segmento.
 * Restituisce t (distanza parametrica lungo il raggio) oppure null.
 */
function raySegment(origin: Point, dx: number, dy: number, s: Segment): number | null {
  const sx = s.b.x - s.a.x;
  const sy = s.b.y - s.a.y;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-12) return null; // paralleli
  const ox = s.a.x - origin.x;
  const oy = s.a.y - origin.y;
  const t = (ox * sy - oy * sx) / denom;
  const u = (ox * dy - oy * dx) / denom;
  if (t < 0 || u < -1e-9 || u > 1 + 1e-9) return null;
  return t;
}

/**
 * Poligono di visibilità da `origin` rispetto ai segmenti che bloccano la vista.
 * Algoritmo a ventaglio: un raggio verso ogni estremo (più due leggermente ruotati
 * per "scivolare" oltre gli spigoli), intersezione più vicina, ordinamento per angolo.
 *
 * `bounds` racchiude la scena: senza muri la vista arriva fino ai suoi bordi.
 * Il limite di raggio (vista/scurovisione) si applica a valle, con un clip circolare.
 */
export function visibilityPolygon(
  origin: Point,
  blockers: Segment[],
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): Point[] {
  const { minX, minY, maxX, maxY } = bounds;
  const segments: Segment[] = [
    ...blockers,
    { a: { x: minX, y: minY }, b: { x: maxX, y: minY } },
    { a: { x: maxX, y: minY }, b: { x: maxX, y: maxY } },
    { a: { x: maxX, y: maxY }, b: { x: minX, y: maxY } },
    { a: { x: minX, y: maxY }, b: { x: minX, y: minY } },
  ];

  const angles: number[] = [];
  const EPS = 1e-4;
  for (const s of segments) {
    for (const p of [s.a, s.b]) {
      const angle = Math.atan2(p.y - origin.y, p.x - origin.x);
      angles.push(angle - EPS, angle, angle + EPS);
    }
  }
  angles.sort((a, b) => a - b);

  const points: Point[] = [];
  let lastAngle = Number.NaN;
  for (const angle of angles) {
    if (angle === lastAngle) continue;
    lastAngle = angle;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let best = Infinity;
    for (const s of segments) {
      const t = raySegment(origin, dx, dy, s);
      if (t !== null && t < best) best = t;
    }
    if (best === Infinity) continue;
    points.push({ x: origin.x + dx * best, y: origin.y + dy * best });
  }
  return points;
}

/** Riquadro che contiene scena e muri (alcuni import hanno coordinate fuori scena). */
export function sceneBounds(map: Pick<GameMap, "width" | "height">, walls: MapWall[]) {
  let minX = 0;
  let minY = 0;
  let maxX = map.width;
  let maxY = map.height;
  for (const w of walls) {
    minX = Math.min(minX, w.a.x, w.b.x);
    minY = Math.min(minY, w.a.y, w.b.y);
    maxX = Math.max(maxX, w.a.x, w.b.x);
    maxY = Math.max(maxY, w.a.y, w.b.y);
  }
  const pad = 10;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/**
 * Raggio visivo effettivo in pixel (Infinity = illimitato, 0 = cieco).
 * I raggi dei token sono in caselle. Con luce globale vale la vista normale;
 * al buio solo la scurovisione.
 */
export function visionRadiusPx(
  token: Pick<MapToken, "vision_range" | "darkvision_range">,
  map: Pick<GameMap, "grid_size" | "global_light">,
) {
  const sight = token.vision_range == null ? Infinity : token.vision_range * map.grid_size;
  if (map.global_light) return sight;
  return Math.min(sight, (token.darkvision_range ?? 0) * map.grid_size);
}

export interface VisionArea {
  tokenId: string;
  origin: Point;
  radius: number;
  polygon: Point[];
}

/** Area visibile di ciascun token con visione attiva. */
export function computeVision(
  map: GameMap,
  walls: MapWall[],
  tokens: MapToken[],
): VisionArea[] {
  const blockers = walls.filter(blocksSight);
  const bounds = sceneBounds(map, walls);
  return tokens
    .filter((t) => t.vision_enabled)
    .map((t) => {
      const origin = { x: t.x, y: t.y };
      const radius = visionRadiusPx(t, map);
      // Ottimizzazione: con raggio finito bastano i muri vicini.
      const relevant =
        radius === Infinity
          ? blockers
          : blockers.filter((w) => distanceToSegment(origin, w) <= radius);
      return {
        tokenId: t.id,
        origin,
        radius,
        polygon: radius > 0 ? visibilityPolygon(origin, relevant, bounds) : [],
      };
    });
}

// ---------------------------------------------------------------------------
// griglia
// ---------------------------------------------------------------------------

type GridSpec = Pick<GameMap, "grid_size" | "grid_offset_x" | "grid_offset_y">;

/** Aggancia un punto all'intersezione o al centro/metà lato più vicino (passo = mezza cella). */
export function snapToGrid(p: Point, grid: GridSpec, step = 0.5): Point {
  const s = grid.grid_size * step;
  return {
    x: Math.round((p.x - grid.grid_offset_x) / s) * s + grid.grid_offset_x,
    y: Math.round((p.y - grid.grid_offset_y) / s) * s + grid.grid_offset_y,
  };
}

/**
 * Posizione del centro di un token agganciata alla griglia: token di taglia dispari
 * stanno al centro di una cella, quelli di taglia pari su un'intersezione.
 */
export function snapTokenCenter(p: Point, size: number, grid: GridSpec): Point {
  const g = grid.grid_size;
  const half = Math.round(size) % 2 === 1 ? g / 2 : 0;
  return {
    x: Math.round((p.x - grid.grid_offset_x - half) / g) * g + grid.grid_offset_x + half,
    y: Math.round((p.y - grid.grid_offset_y - half) / g) * g + grid.grid_offset_y + half,
  };
}

// ---------------------------------------------------------------------------
// visibilità di punti e collisioni
// ---------------------------------------------------------------------------

export function pointInPolygon(p: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Il punto è visto da almeno una delle aree di visione? */
export function isVisible(p: Point, areas: VisionArea[]) {
  return areas.some(
    (a) =>
      Math.hypot(p.x - a.origin.x, p.y - a.origin.y) <= a.radius && pointInPolygon(p, a.polygon),
  );
}

/**
 * Una porta è visibile se lo è un punto appena "davanti" al suo centro, dal lato
 * di chi guarda (il centro esatto sta sul bordo del poligono e darebbe esiti instabili).
 */
export function isDoorVisible(wall: MapWall, areas: VisionArea[]) {
  const m = midpoint(wall);
  return areas.some((a) => {
    const d = distance(m, a.origin);
    if (d === 0) return true;
    const k = Math.min(3, d) / d;
    const p = { x: m.x + (a.origin.x - m.x) * k, y: m.y + (a.origin.y - m.y) * k };
    return d <= a.radius + 3 && pointInPolygon(p, a.polygon);
  });
}

function orient(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** I due segmenti si intersecano (estremi inclusi)? */
export function segmentsIntersect(p: Segment, q: Segment) {
  const d1 = orient(q.a, q.b, p.a);
  const d2 = orient(q.a, q.b, p.b);
  const d3 = orient(p.a, p.b, q.a);
  const d4 = orient(p.a, p.b, q.b);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (a: Point, b: Point, c: Point) =>
    Math.min(a.x, b.x) <= c.x && c.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= c.y && c.y <= Math.max(a.y, b.y);
  if (d1 === 0 && onSeg(q.a, q.b, p.a)) return true;
  if (d2 === 0 && onSeg(q.a, q.b, p.b)) return true;
  if (d3 === 0 && onSeg(p.a, p.b, q.a)) return true;
  if (d4 === 0 && onSeg(p.a, p.b, q.b)) return true;
  return false;
}

/** Lo spostamento in linea retta da `from` a `to` attraversa un muro che blocca il movimento? */
export function movementBlocked(from: Point, to: Point, walls: MapWall[]) {
  const path = { a: from, b: to };
  return walls.some((w) => blocksMove(w) && segmentsIntersect(path, w));
}
