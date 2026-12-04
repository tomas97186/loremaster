// Disegno delle aree d'effetto sulla mappa (telefono, proiettore, editor del DM).

import type { AreaGeometry, Cell } from "@/lib/combat/area";
import type { View } from "./render";

export interface AreaOverlay {
  geometry: AreaGeometry;
  /** Caselle colpite da evidenziare (anteprima). */
  cells?: Cell[];
  label?: string;
  /** Anteprima di chi sta piazzando: colore più acceso. */
  preview?: boolean;
}

interface Grid {
  grid_size: number;
  grid_offset_x: number;
  grid_offset_y: number;
}

function shapePath(ctx: CanvasRenderingContext2D, a: AreaGeometry) {
  ctx.beginPath();
  switch (a.shape) {
    case "sphere":
    case "cylinder":
      ctx.arc(a.origin.x, a.origin.y, a.size, 0, Math.PI * 2);
      return;
    case "emanation": {
      const b = a.box ?? { x: a.origin.x, y: a.origin.y, half: 0 };
      ctx.roundRect(b.x - b.half - a.size, b.y - b.half - a.size, (b.half + a.size) * 2, (b.half + a.size) * 2, a.size);
      return;
    }
    case "cube":
      if (a.aligned) {
        ctx.rect(a.origin.x - a.size / 2, a.origin.y - a.size / 2, a.size, a.size);
        return;
      }
      break;
  }
  const c = Math.cos(a.angle);
  const s = Math.sin(a.angle);
  const at = (along: number, perp: number) => ({ x: a.origin.x + c * along - s * perp, y: a.origin.y + s * along + c * perp });
  const pts =
    a.shape === "cone"
      ? [at(0, 0), at(a.size, -a.size / 2), at(a.size, a.size / 2)]
      : (() => {
          const w = (a.shape === "line" ? a.width : a.size) / 2;
          return [at(0, -w), at(a.size, -w), at(a.size, w), at(0, w)];
        })();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath();
}

export function drawAreas(ctx: CanvasRenderingContext2D, areas: AreaOverlay[], grid: Grid, view: View) {
  for (const o of areas) {
    const a = o.geometry;
    const fill = o.preview ? "rgba(248,113,113,0.22)" : "rgba(251,146,60,0.18)";
    const stroke = o.preview ? "rgba(248,113,113,0.95)" : "rgba(251,146,60,0.9)";
    ctx.save();
    if (o.cells?.length) {
      const g = grid.grid_size;
      ctx.fillStyle = o.preview ? "rgba(239,68,68,0.28)" : "rgba(251,146,60,0.22)";
      for (const cell of o.cells) ctx.fillRect(grid.grid_offset_x + cell.col * g, grid.grid_offset_y + cell.row * g, g, g);
    }
    shapePath(ctx, a);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.setLineDash(o.preview ? [] : [10 / view.scale, 6 / view.scale]);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.5 / view.scale;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(a.origin.x, a.origin.y, 5 / view.scale, 0, Math.PI * 2);
    ctx.fill();

    if (o.label) {
      const fs = 14 / view.scale;
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const w = ctx.measureText(o.label).width + 14 / view.scale;
      const h = fs + 10 / view.scale;
      const ly = a.origin.y - 18 / view.scale - h / 2;
      ctx.fillStyle = "rgba(0,0,0,0.75)";
      ctx.beginPath();
      ctx.roundRect(a.origin.x - w / 2, ly - h / 2, w, h, 7 / view.scale);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(o.label, a.origin.x, ly + 1 / view.scale);
    }
    ctx.restore();
  }
}
