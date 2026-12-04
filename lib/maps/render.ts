// Disegno della mappa su Canvas 2D. Funzioni senza stato: ricevono il
// contesto e i dati, così il componente React resta snello.

import type { GameMap, MapToken, MapWall } from "@/lib/db/types";
import type { HpStatus } from "@/lib/rules/dnd5e/hp";
import { isDoor, isVisible, midpoint, type Point, type VisionArea } from "./geometry";

export { isVisible, pointInPolygon } from "./geometry";

export interface View {
  /** Traslazione in pixel CSS e scala (pixel schermo per pixel scena). */
  x: number;
  y: number;
  scale: number;
}

export type FogMode = "dm" | "player";

export const WALL_COLORS: Record<MapWall["kind"], string> = {
  wall: "#f5ecd8",
  door: "#4ade80",
  secret: "#c084fc",
  window: "#38bdf8",
  invisible: "#94a3b8",
};

export function wallColor(w: MapWall) {
  if (isDoor(w) && w.doorState === "locked") return "#f87171";
  return WALL_COLORS[w.kind];
}

export function screenToWorld(p: Point, view: View): Point {
  return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
}

export function worldToScreen(p: Point, view: View): Point {
  return { x: p.x * view.scale + view.x, y: p.y * view.scale + view.y };
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  map: GameMap,
  view: View,
  viewport: { width: number; height: number },
) {
  const g = map.grid_size;
  if (!map.grid_visible || g * view.scale < 6) return;
  const tl = screenToWorld({ x: 0, y: 0 }, view);
  const br = screenToWorld({ x: viewport.width, y: viewport.height }, view);
  const x0 = Math.max(0, tl.x);
  const y0 = Math.max(0, tl.y);
  const x1 = Math.min(map.width, br.x);
  const y1 = Math.min(map.height, br.y);
  if (x1 <= x0 || y1 <= y0) return;

  ctx.save();
  ctx.strokeStyle = map.grid_color;
  ctx.globalAlpha = map.grid_alpha;
  ctx.lineWidth = 1 / view.scale;
  ctx.beginPath();
  const ox = map.grid_offset_x;
  const oy = map.grid_offset_y;
  for (let x = ox + Math.ceil((x0 - ox) / g) * g; x <= x1; x += g) {
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
  }
  for (let y = oy + Math.ceil((y0 - oy) / g) * g; y <= y1; y += g) {
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
  }
  ctx.stroke();
  ctx.restore();
}

export const DOOR_ICON_PX = 14;

export function drawWalls(
  ctx: CanvasRenderingContext2D,
  walls: MapWall[],
  view: View,
  opts: { selectedId: string | null; showEndpoints: boolean },
) {
  const lw = 3 / view.scale;
  ctx.save();
  ctx.lineCap = "round";

  for (const w of walls) {
    const selected = w.id === opts.selectedId;
    const color = wallColor(w);
    // contorno scuro per leggibilità su qualsiasi immagine
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.lineWidth = lw + 2 / view.scale;
    ctx.beginPath();
    ctx.moveTo(w.a.x, w.a.y);
    ctx.lineTo(w.b.x, w.b.y);
    ctx.stroke();

    const dashed = w.kind === "invisible" || (isDoor(w) && w.doorState === "open");
    ctx.setLineDash(dashed ? [8 / view.scale, 6 / view.scale] : []);
    ctx.strokeStyle = selected ? "#fbbf24" : color;
    ctx.lineWidth = selected ? lw * 1.6 : lw;
    ctx.beginPath();
    ctx.moveTo(w.a.x, w.a.y);
    ctx.lineTo(w.b.x, w.b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (opts.showEndpoints) {
    const r = 3 / view.scale;
    ctx.fillStyle = "#f5ecd8";
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    ctx.lineWidth = 1 / view.scale;
    for (const w of walls) {
      for (const p of [w.a, w.b]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  const sel = walls.find((w) => w.id === opts.selectedId);
  if (sel) {
    const r = 6 / view.scale;
    ctx.fillStyle = "#fbbf24";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5 / view.scale;
    for (const p of [sel.a, sel.b]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Icone cliccabili delle porte (anche in anteprima giocatore, per aprirle). */
export function drawDoorIcons(ctx: CanvasRenderingContext2D, walls: MapWall[], view: View, includeSecret: boolean) {
  const s = DOOR_ICON_PX / view.scale;
  ctx.save();
  for (const w of walls) {
    if (!isDoor(w) || (w.kind === "secret" && !includeSecret)) continue;
    const m = midpoint(w);
    ctx.fillStyle = w.doorState === "open" ? "rgba(0,0,0,0.55)" : wallColor(w);
    ctx.strokeStyle = w.doorState === "open" ? wallColor(w) : "#000";
    ctx.lineWidth = 2 / view.scale;
    ctx.beginPath();
    ctx.roundRect(m.x - s / 2, m.y - s / 2, s, s, 3 / view.scale);
    ctx.fill();
    ctx.stroke();
    if (w.doorState === "locked") {
      ctx.fillStyle = "#000";
      ctx.beginPath();
      ctx.arc(m.x, m.y, s / 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function tokenFallbackColor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return `hsl(${Math.abs(h) % 360} 55% 42%)`;
}

/** PF da disegnare su un token: stato descrittivo e, solo per il DM, la frazione. */
export interface TokenHpDisplay {
  status: HpStatus;
  /** PF attuali / massimi (0-1). Assente = solo stato descrittivo. */
  fraction?: number;
}

const STATUS_COLOR: Record<HpStatus, string | null> = {
  unhurt: null,
  wounded: "#f59e0b",
  bloodied: "#dc2626",
  down: "#6b7280",
  dead: "#111827",
};

function hpBarColor(fraction: number) {
  if (fraction > 0.5) return "#22c55e";
  if (fraction > 0.25) return "#f59e0b";
  return "#dc2626";
}

function drawTokenHp(ctx: CanvasRenderingContext2D, t: MapToken, r: number, view: View, hp: TokenHpDisplay) {
  const down = hp.status === "down" || hp.status === "dead";
  if (down) {
    // A terra: token scurito con una croce.
    ctx.beginPath();
    ctx.arc(t.x, t.y, r * 0.9, 0, Math.PI * 2);
    ctx.fillStyle = hp.status === "dead" ? "rgba(0,0,0,0.65)" : "rgba(17,24,39,0.5)";
    ctx.fill();
    ctx.beginPath();
    const k = r * 0.45;
    ctx.moveTo(t.x - k, t.y - k);
    ctx.lineTo(t.x + k, t.y + k);
    ctx.moveTo(t.x + k, t.y - k);
    ctx.lineTo(t.x - k, t.y + k);
    ctx.lineWidth = Math.max(2 / view.scale, r * 0.12);
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(220,38,38,0.9)";
    ctx.stroke();
  }
  if (hp.fraction != null && !down) {
    const w = r * 1.5;
    const h = Math.max(4 / view.scale, r * 0.13);
    const x = t.x - w / 2;
    const y = t.y + r * 0.9 - h * 0.6;
    ctx.fillStyle = "rgba(0,0,0,0.75)";
    ctx.beginPath();
    ctx.roundRect(x - 1 / view.scale, y - 1 / view.scale, w + 2 / view.scale, h + 2 / view.scale, h / 2);
    ctx.fill();
    ctx.fillStyle = hpBarColor(hp.fraction);
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(0, Math.min(1, hp.fraction)) * w, h, h / 2);
    ctx.fill();
    return;
  }
  const color = STATUS_COLOR[hp.status];
  if (!color || down) return;
  // Stato descrittivo: pallino in alto a destra.
  const pr = Math.max(4 / view.scale, r * 0.2);
  const px = t.x + r * 0.64;
  const py = t.y - r * 0.64;
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5 / view.scale, pr * 0.3);
  ctx.strokeStyle = "#f5ecd8";
  ctx.stroke();
}

export function drawTokens(
  ctx: CanvasRenderingContext2D,
  tokens: MapToken[],
  map: GameMap,
  view: View,
  opts: {
    images: Map<string, HTMLImageElement>;
    selectedId: string | null;
    viewerIds: Set<string>;
    fogMode: FogMode;
    areas: VisionArea[];
    hasVision: boolean;
    /** PF da mostrare su ciascun token (null = niente). */
    hpOf?: (t: MapToken) => TokenHpDisplay | null;
    /** Token di chi è di turno in combattimento (anello evidenziato). */
    turnIds?: ReadonlySet<string>;
  },
) {
  for (const t of tokens) {
    const isViewer = opts.viewerIds.has(t.id);
    // In anteprima giocatore: niente token nascosti né fuori dalla vista.
    if (opts.fogMode === "player" && opts.hasVision && !isViewer) {
      if (t.hidden || !isVisible(t, opts.areas)) continue;
    }
    const r = (t.size * map.grid_size) / 2;
    ctx.save();
    ctx.globalAlpha = t.hidden ? 0.45 : 1;

    // ombra
    ctx.beginPath();
    ctx.arc(t.x, t.y + r * 0.06, r * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fill();

    // di turno: alone verde attorno al token
    if (opts.turnIds?.has(t.id)) {
      ctx.beginPath();
      ctx.arc(t.x, t.y, r * 0.9 + Math.max(6 / view.scale, r * 0.16), 0, Math.PI * 2);
      ctx.fillStyle = "rgba(52,211,153,0.28)";
      ctx.fill();
      ctx.lineWidth = Math.max(3 / view.scale, r * 0.08);
      ctx.strokeStyle = "#34d399";
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(t.x, t.y, r * 0.9, 0, Math.PI * 2);
    ctx.fillStyle = t.color ?? tokenFallbackColor(t.id);
    ctx.fill();

    const img = t.image_url ? opts.images.get(t.image_url) : undefined;
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.save();
      ctx.clip();
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      ctx.drawImage(
        img,
        (img.naturalWidth - side) / 2,
        (img.naturalHeight - side) / 2,
        side,
        side,
        t.x - r * 0.9,
        t.y - r * 0.9,
        r * 1.8,
        r * 1.8,
      );
      ctx.restore();
    } else {
      ctx.fillStyle = "#fff";
      ctx.font = `600 ${r * 0.7}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initialsOf(t.name), t.x, t.y + r * 0.04);
    }

    ctx.beginPath();
    ctx.arc(t.x, t.y, r * 0.9, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2 / view.scale, r * 0.06);
    ctx.strokeStyle = t.id === opts.selectedId ? "#fbbf24" : isViewer ? "#f5c46a" : "#f5ecd8";
    ctx.stroke();
    if (t.id === opts.selectedId) {
      ctx.beginPath();
      ctx.arc(t.x, t.y, r * 0.9 + 4 / view.scale, 0, Math.PI * 2);
      ctx.lineWidth = 2 / view.scale;
      ctx.strokeStyle = "rgba(251,191,36,0.6)";
      ctx.stroke();
    }

    const hp = opts.hpOf?.(t);
    if (hp) drawTokenHp(ctx, t, r, view, hp);

    // etichetta
    if (r * view.scale > 14) {
      const fs = 12 / view.scale;
      ctx.font = `600 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const y = t.y + r * 0.9 + 4 / view.scale;
      const w = ctx.measureText(t.name).width + 10 / view.scale;
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      ctx.beginPath();
      ctx.roundRect(t.x - w / 2, y, w, fs + 6 / view.scale, 4 / view.scale);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(t.name, t.x, y + 3 / view.scale);
    }
    ctx.restore();
  }
}

function initialsOf(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/**
 * Nebbia: copre tutto e "buca" le aree viste dai token selezionati.
 * Disegnata su un canvas d'appoggio e poi composta sopra la scena.
 */
export function drawFog(
  target: CanvasRenderingContext2D,
  fog: HTMLCanvasElement,
  areas: VisionArea[],
  view: View,
  dpr: number,
  mode: FogMode,
) {
  const fctx = fog.getContext("2d");
  if (!fctx) return;
  if (fog.width !== target.canvas.width || fog.height !== target.canvas.height) {
    fog.width = target.canvas.width;
    fog.height = target.canvas.height;
  }
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.globalCompositeOperation = "source-over";
  fctx.clearRect(0, 0, fog.width, fog.height);
  fctx.fillStyle = mode === "player" ? "rgb(8,6,5)" : "rgba(8,6,5,0.62)";
  fctx.fillRect(0, 0, fog.width, fog.height);

  fctx.globalCompositeOperation = "destination-out";
  fctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.x, dpr * view.y);
  fctx.fillStyle = "#000";
  for (const a of areas) {
    if (a.polygon.length < 3) continue;
    fctx.save();
    if (Number.isFinite(a.radius)) {
      fctx.beginPath();
      fctx.arc(a.origin.x, a.origin.y, a.radius, 0, Math.PI * 2);
      fctx.clip();
    }
    fctx.beginPath();
    fctx.moveTo(a.polygon[0].x, a.polygon[0].y);
    for (let i = 1; i < a.polygon.length; i++) fctx.lineTo(a.polygon[i].x, a.polygon[i].y);
    fctx.closePath();
    fctx.fill();
    fctx.restore();
  }
  fctx.globalCompositeOperation = "source-over";

  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(fog, 0, 0);
  target.restore();
}

/** Canvas piccolo (una cella = un pixel) con le zone esplorate, da scalare sulla scena. */
export function fogMaskCanvas(fog: { cols: number; rows: number; bits: Uint8Array }) {
  const canvas = document.createElement("canvas");
  canvas.width = fog.cols;
  canvas.height = fog.rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const img = ctx.createImageData(fog.cols, fog.rows);
  const n = fog.cols * fog.rows;
  for (let i = 0; i < n; i++) {
    if (fog.bits[i >> 3] & (1 << (i & 7))) img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Nebbia per giocatori e proiettore: buio pieno, zone esplorate in penombra,
 * zone viste ora completamente scoperte.
 */
export function drawLiveFog(
  target: CanvasRenderingContext2D,
  fogCanvas: HTMLCanvasElement,
  areas: VisionArea[],
  explored: { canvas: HTMLCanvasElement; width: number; height: number } | null,
  view: View,
  dpr: number,
  exploredReveal = 0.5,
) {
  const fctx = fogCanvas.getContext("2d");
  if (!fctx) return;
  if (fogCanvas.width !== target.canvas.width || fogCanvas.height !== target.canvas.height) {
    fogCanvas.width = target.canvas.width;
    fogCanvas.height = target.canvas.height;
  }
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.globalCompositeOperation = "source-over";
  fctx.globalAlpha = 1;
  fctx.fillStyle = "rgb(6,5,4)";
  fctx.fillRect(0, 0, fogCanvas.width, fogCanvas.height);

  fctx.globalCompositeOperation = "destination-out";
  fctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.x, dpr * view.y);
  if (explored) {
    fctx.globalAlpha = exploredReveal;
    fctx.imageSmoothingEnabled = true;
    fctx.drawImage(explored.canvas, 0, 0, explored.width, explored.height);
    fctx.globalAlpha = 1;
  }
  fctx.fillStyle = "#000";
  for (const a of areas) {
    if (a.polygon.length < 3) continue;
    fctx.save();
    if (Number.isFinite(a.radius)) {
      fctx.beginPath();
      fctx.arc(a.origin.x, a.origin.y, a.radius, 0, Math.PI * 2);
      fctx.clip();
    }
    fctx.beginPath();
    fctx.moveTo(a.polygon[0].x, a.polygon[0].y);
    for (let i = 1; i < a.polygon.length; i++) fctx.lineTo(a.polygon[i].x, a.polygon[i].y);
    fctx.closePath();
    fctx.fill();
    fctx.restore();
  }
  fctx.globalCompositeOperation = "source-over";

  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(fogCanvas, 0, 0);
  target.restore();
}
