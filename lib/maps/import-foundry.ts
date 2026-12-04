// Import di muri/porte/finestre da esportazioni in stile Foundry VTT
// (formato "legacy" <= v9 con move/sense/sound 0-1-2 e formato v10+ con
// move/sight/light 0-10-20-30-40). Funzione pura: gira anche lato client.

import { newId } from "@/lib/maps/id";
import { z } from "zod";
import type { DoorState, MapWall, WallKind } from "@/lib/db/types";

const num = z.coerce.number();

const wallSchema = z.object({
  c: z.tuple([num, num, num, num]),
  move: num.optional(),
  sense: num.optional(),
  sight: num.optional(),
  door: num.optional(),
  ds: num.optional(),
});

const gridObject = z.object({
  size: num.optional(),
  distance: num.optional(),
  units: z.string().optional(),
});

const sceneSchema = z.object({
  name: z.string().optional(),
  width: num.optional(),
  height: num.optional(),
  grid: z.union([num, gridObject]).optional(),
  gridDistance: num.optional(),
  gridUnits: z.string().optional(),
  shiftX: num.optional(),
  shiftY: num.optional(),
  padding: num.optional(),
  globalLight: z.boolean().optional(),
  walls: z.array(z.unknown()).default([]),
  lights: z.array(z.unknown()).optional(),
});

export interface ImportedScene {
  name: string | null;
  width: number | null;
  height: number | null;
  gridSize: number | null;
  gridDistance: number | null;
  gridUnits: string | null;
  gridOffsetX: number;
  gridOffsetY: number;
  globalLight: boolean | null;
  walls: MapWall[];
  stats: {
    walls: number;
    doors: number;
    secretDoors: number;
    windows: number;
    invisible: number;
    skipped: number;
    lights: number;
  };
}

function doorStateFrom(ds: number | undefined): DoorState {
  if (ds === 1) return "open";
  if (ds === 2) return "locked";
  return "closed";
}

/**
 * Converte un muro Foundry nel tipo interno. Restituisce null per i segmenti
 * che non bloccano nulla (inutili per noi).
 */
function kindFrom(w: z.infer<typeof wallSchema>): WallKind | null {
  if (w.door === 1) return "door";
  if (w.door === 2) return "secret";

  const move = w.move ?? 1;
  // v10+: `sight` (0 nessuno, 10 limitato, 20 normale, 30/40 prossimità/distanza).
  // legacy: `sense` (0 nessuno, 1 normale, 2 limitato).
  const isV10 = w.sight !== undefined;
  const sight = isV10 ? w.sight! : (w.sense ?? 1);
  const seeThrough = isV10 ? sight === 0 || sight >= 30 : sight === 0;

  if (move === 0 && seeThrough) return null;
  if (seeThrough) return "window";
  // Muri limitati (terreno) o che bloccano solo la vista: trattati come muri pieni.
  return "wall";
}

export class MapImportError extends Error {}

export function parseFoundryScene(raw: string): ImportedScene {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new MapImportError("Il file non è un JSON valido.");
  }
  const parsed = sceneSchema.safeParse(json);
  if (!parsed.success) {
    throw new MapImportError("Formato non riconosciuto: manca l'elenco dei muri (\"walls\").");
  }
  const scene = parsed.data;

  const gridSize =
    typeof scene.grid === "number" ? scene.grid : (scene.grid?.size ?? null);
  const gridDistance =
    scene.gridDistance ?? (typeof scene.grid === "object" ? scene.grid.distance : undefined) ?? null;
  const gridUnits =
    scene.gridUnits ?? (typeof scene.grid === "object" ? scene.grid.units : undefined) ?? null;

  // Foundry aggiunge un bordo (padding) attorno alla scena: le coordinate dei
  // muri sono nello spazio del canvas, quindi lo sottraiamo.
  let padX = 0;
  let padY = 0;
  if (scene.padding && gridSize && scene.width && scene.height) {
    padX = Math.ceil((scene.width * scene.padding) / gridSize) * gridSize;
    padY = Math.ceil((scene.height * scene.padding) / gridSize) * gridSize;
  }

  const stats = { walls: 0, doors: 0, secretDoors: 0, windows: 0, invisible: 0, skipped: 0, lights: scene.lights?.length ?? 0 };
  const walls: MapWall[] = [];
  for (const item of scene.walls) {
    const w = wallSchema.safeParse(item);
    if (!w.success) {
      stats.skipped++;
      continue;
    }
    const kind = kindFrom(w.data);
    const [x1, y1, x2, y2] = w.data.c;
    if (!kind || (x1 === x2 && y1 === y2)) {
      stats.skipped++;
      continue;
    }
    const wall: MapWall = {
      id: newId(),
      a: { x: x1 - padX, y: y1 - padY },
      b: { x: x2 - padX, y: y2 - padY },
      kind,
    };
    if (kind === "door" || kind === "secret") wall.doorState = doorStateFrom(w.data.ds);
    walls.push(wall);
    if (kind === "wall") stats.walls++;
    else if (kind === "door") stats.doors++;
    else if (kind === "secret") stats.secretDoors++;
    else if (kind === "window") stats.windows++;
    else stats.invisible++;
  }

  return {
    name: scene.name ?? null,
    width: scene.width ?? null,
    height: scene.height ?? null,
    gridSize,
    gridDistance,
    gridUnits,
    gridOffsetX: scene.shiftX ?? 0,
    gridOffsetY: scene.shiftY ?? 0,
    globalLight: scene.globalLight ?? null,
    walls,
    stats,
  };
}

/** Scala muri e griglia quando l'immagine caricata ha una risoluzione diversa dalla scena esportata. */
export function scaleScene(scene: ImportedScene, factor: number): ImportedScene {
  if (factor === 1) return scene;
  const s = (p: { x: number; y: number }) => ({ x: p.x * factor, y: p.y * factor });
  return {
    ...scene,
    width: scene.width ? Math.round(scene.width * factor) : null,
    height: scene.height ? Math.round(scene.height * factor) : null,
    gridSize: scene.gridSize ? scene.gridSize * factor : null,
    gridOffsetX: scene.gridOffsetX * factor,
    gridOffsetY: scene.gridOffsetY * factor,
    walls: scene.walls.map((w) => ({ ...w, a: s(w.a), b: s(w.b) })),
  };
}
