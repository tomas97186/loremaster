"use client";

import { newId } from "@/lib/maps/id";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GameMap, MapToken, MapWall, WallKind } from "@/lib/db/types";
import {
  distance,
  distanceToSegment,
  isDoor,
  midpoint,
  snapToGrid,
  snapTokenCenter,
  type Point,
  type VisionArea,
} from "@/lib/maps/geometry";
import {
  DOOR_ICON_PX,
  drawDoorIcons,
  drawFog,
  drawGrid,
  drawTokens,
  drawWalls,
  screenToWorld,
  wallColor,
  type FogMode,
  type TokenHpDisplay,
  type View,
} from "@/lib/maps/render";
import { drawAreas, type AreaOverlay } from "@/lib/maps/render-area";

export type Tool = "select" | WallKind;
export type Selection = { type: "token" | "wall"; id: string } | null;

type Drag =
  | { kind: "pan"; startX: number; startY: number; viewX: number; viewY: number }
  | { kind: "token"; id: string; dx: number; dy: number; moved: boolean }
  | { kind: "endpoint"; from: Point; current: Point; before: MapWall[] };

const HIT_PX = 8;
const SNAP_ENDPOINT_PX = 12;

export interface MapCanvasHandle {
  fit: () => void;
  center: () => Point;
}

export function MapCanvas({
  map,
  walls,
  tokens,
  tool,
  snap,
  selection,
  onSelect,
  areas,
  viewerIds,
  fogMode,
  onWallsChange,
  onTokenMove,
  onDoorToggle,
  handleRef,
  hpOf,
  turnIds,
  areaOverlays,
  onAreaAim,
}: {
  map: GameMap;
  walls: MapWall[];
  tokens: MapToken[];
  tool: Tool;
  snap: boolean;
  selection: Selection;
  onSelect: (s: Selection) => void;
  areas: VisionArea[];
  viewerIds: Set<string>;
  fogMode: FogMode;
  /** `before` = stato precedente, da mettere nella cronologia annulla. */
  onWallsChange: (next: MapWall[], before: MapWall[]) => void;
  onTokenMove: (id: string, p: Point, final: boolean) => void;
  onDoorToggle: (id: string) => void;
  handleRef: React.MutableRefObject<MapCanvasHandle | null>;
  /** PF da disegnare sui token (barre per il DM). */
  hpOf?: (t: MapToken) => TokenHpDisplay | null;
  /** Token di chi è di turno in combattimento. */
  turnIds?: ReadonlySet<string>;
  /** Aree d'effetto da disegnare. */
  areaOverlays?: AreaOverlay[];
  /** Piazzamento di un'area: il puntatore la orienta (final=false), il clic la fissa (final=true). */
  onAreaAim?: (p: Point, final: boolean) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 0.2 });
  const [hover, setHover] = useState<Point | null>(null);
  const [chainStart, setChainStart] = useState<Point | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [loadedBg, setLoadedBg] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  const bgImage = loadedBg && loadedBg.url === map.image_url ? loadedBg.img : null;
  const [imageTick, setImageTick] = useState(0);
  const imagesRef = useRef(new Map<string, HTMLImageElement>());
  const dragRef = useRef<Drag | null>(null);
  const fittedRef = useRef(false);

  const playerView = fogMode === "player" && viewerIds.size > 0;

  // --- dimensioni del contenitore -------------------------------------------
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (!size.width || !size.height) return;
    const scale = Math.min(size.width / map.width, size.height / map.height) * 0.95;
    setView({
      scale,
      x: (size.width - map.width * scale) / 2,
      y: (size.height - map.height * scale) / 2,
    });
  }, [size.width, size.height, map.width, map.height]);

  useEffect(() => {
    if (!fittedRef.current && size.width && size.height) {
      fittedRef.current = true;
      fit();
    }
  }, [fit, size.width, size.height]);

  useEffect(() => {
    handleRef.current = {
      fit,
      center: () => screenToWorld({ x: size.width / 2, y: size.height / 2 }, view),
    };
  }, [fit, handleRef, size.width, size.height, view]);

  // --- immagini ---------------------------------------------------------------
  useEffect(() => {
    const url = map.image_url;
    if (!url) return;
    const img = new Image();
    img.onload = () => setLoadedBg({ url, img });
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [map.image_url]);

  useEffect(() => {
    for (const t of tokens) {
      if (!t.image_url || imagesRef.current.has(t.image_url)) continue;
      const img = new Image();
      img.onload = () => setImageTick((n) => n + 1);
      img.src = t.image_url;
      imagesRef.current.set(t.image_url, img);
    }
  }, [tokens]);

  // --- disegno ----------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size.width * dpr || canvas.height !== size.height * dpr) {
      canvas.width = size.width * dpr;
      canvas.height = size.height * dpr;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = requestAnimationFrame(() => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#0d0a08";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.x, dpr * view.y);
      ctx.imageSmoothingQuality = "high";

      if (bgImage) {
        ctx.drawImage(bgImage, 0, 0, map.width, map.height);
      } else {
        ctx.fillStyle = "#2a221b";
        ctx.fillRect(0, 0, map.width, map.height);
      }
      drawGrid(ctx, map, view, size);

      const hasVision = viewerIds.size > 0;
      if (!playerView) {
        drawWalls(ctx, walls, view, {
          selectedId: selection?.type === "wall" ? selection.id : null,
          showEndpoints: tool !== "select",
        });
      }

      if (areaOverlays?.length) drawAreas(ctx, areaOverlays, map, view);

      drawTokens(ctx, tokens, map, view, {
        images: imagesRef.current,
        selectedId: selection?.type === "token" ? selection.id : null,
        viewerIds,
        fogMode,
        areas,
        hasVision,
        // In anteprima giocatore niente barre: si vede ciò che vede il tavolo.
        hpOf: playerView ? undefined : hpOf,
        turnIds,
      });

      if (hasVision) {
        fogRef.current ??= document.createElement("canvas");
        drawFog(ctx, fogRef.current, areas, view, dpr, fogMode);
      }

      // porte cliccabili sopra la nebbia
      drawDoorIcons(ctx, walls, view, !playerView);

      // raggio visivo del token selezionato (solo vista DM)
      const selToken =
        selection?.type === "token" ? tokens.find((t) => t.id === selection.id) : undefined;
      const selArea = selToken && areas.find((a) => a.tokenId === selToken.id);
      if (!playerView && selArea && Number.isFinite(selArea.radius) && selArea.radius > 0) {
        ctx.save();
        ctx.setLineDash([10 / view.scale, 8 / view.scale]);
        ctx.strokeStyle = "rgba(245,196,106,0.8)";
        ctx.lineWidth = 2 / view.scale;
        ctx.beginPath();
        ctx.arc(selArea.origin.x, selArea.origin.y, selArea.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // anteprima del segmento in disegno
      if (tool !== "select" && hover) {
        ctx.save();
        const color = wallColor({ id: "", a: hover, b: hover, kind: tool, doorState: "closed" });
        if (chainStart) {
          ctx.setLineDash([6 / view.scale, 4 / view.scale]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 3 / view.scale;
          ctx.beginPath();
          ctx.moveTo(chainStart.x, chainStart.y);
          ctx.lineTo(hover.x, hover.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.strokeStyle = "#000";
        ctx.lineWidth = 1.5 / view.scale;
        ctx.beginPath();
        ctx.arc(hover.x, hover.y, 5 / view.scale, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    size,
    view,
    map,
    walls,
    tokens,
    bgImage,
    imageTick,
    selection,
    tool,
    hover,
    chainStart,
    areas,
    viewerIds,
    fogMode,
    playerView,
    hpOf,
    turnIds,
    areaOverlays,
  ]);

  // --- utilità di interazione -------------------------------------------------
  const localPoint = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  /** Aggancio: prima agli estremi dei muri esistenti, poi alla griglia (Shift disattiva). */
  const snapPoint = (world: Point, shift: boolean, ignore?: Point): Point => {
    const tol = SNAP_ENDPOINT_PX / view.scale;
    let best: Point | null = null;
    let bestD = tol;
    for (const w of walls) {
      for (const p of [w.a, w.b]) {
        if (ignore && p.x === ignore.x && p.y === ignore.y) continue;
        const d = distance(world, p);
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (best) return { ...best };
    if (snap && !shift) return snapToGrid(world, map);
    return { x: Math.round(world.x), y: Math.round(world.y) };
  };

  const hitDoor = (world: Point) => {
    const tol = (DOOR_ICON_PX / 2 + 3) / view.scale;
    return walls.find((w) => {
      if (!isDoor(w) || (playerView && w.kind === "secret")) return false;
      const m = midpoint(w);
      return Math.abs(world.x - m.x) <= tol && Math.abs(world.y - m.y) <= tol;
    });
  };

  const hitToken = (world: Point) => {
    for (let i = tokens.length - 1; i >= 0; i--) {
      const t = tokens[i];
      if (distance(world, t) <= (t.size * map.grid_size) / 2) return t;
    }
    return undefined;
  };

  const hitWall = (world: Point) => {
    const tol = HIT_PX / view.scale;
    let best: MapWall | undefined;
    let bestD = tol;
    for (const w of walls) {
      const d = distanceToSegment(world, w);
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
    return best;
  };

  const endChain = () => setChainStart(null);

  // Cambio strumento: interrompe la catena in corso.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset legato allo strumento
    setChainStart(null);
  }, [tool]);

  // --- tastiera (spazio = pan temporaneo, Esc = fine catena) ------------------
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpaceDown(true);
      }
      if (e.key === "Escape") setChainStart(null);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // --- zoom con la rotella (listener non passivo per poter fare preventDefault) ---
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      setView((v) => {
        const factor = Math.pow(1.0015, -e.deltaY);
        const scale = Math.min(6, Math.max(0.02, v.scale * factor));
        const k = scale / v.scale;
        return { scale, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k };
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  // --- puntatore ----------------------------------------------------------------
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = localPoint(e);
    const world = screenToWorld(screen, view);
    e.currentTarget.setPointerCapture(e.pointerId);

    const startPan = () => {
      dragRef.current = { kind: "pan", startX: screen.x, startY: screen.y, viewX: view.x, viewY: view.y };
    };

    if (e.button === 1 || spaceDown) return startPan();
    if (e.button === 2) {
      if (chainStart) endChain();
      else startPan();
      return;
    }
    if (e.button !== 0) return;

    if (onAreaAim) {
      onAreaAim(world, true);
      return;
    }

    if (tool !== "select") {
      const p = snapPoint(world, e.shiftKey);
      if (!chainStart) {
        setChainStart(p);
        return;
      }
      if (p.x === chainStart.x && p.y === chainStart.y) {
        endChain();
        return;
      }
      const wall: MapWall = { id: newId(), a: chainStart, b: p, kind: tool };
      if (isDoor(wall)) wall.doorState = "closed";
      onWallsChange([...walls, wall], walls);
      // Le porte sono singoli segmenti: la catena si chiude subito.
      setChainStart(isDoor(wall) ? null : p);
      return;
    }

    // strumento selezione
    const door = hitDoor(world);
    if (door) {
      onDoorToggle(door.id);
      return;
    }

    if (!playerView && selection?.type === "wall") {
      const sel = walls.find((w) => w.id === selection.id);
      const tol = 9 / view.scale;
      const end = sel && [sel.a, sel.b].find((p) => distance(world, p) <= tol);
      if (end) {
        dragRef.current = { kind: "endpoint", from: { ...end }, current: { ...end }, before: walls };
        return;
      }
    }

    const token = hitToken(world);
    if (token) {
      onSelect({ type: "token", id: token.id });
      dragRef.current = { kind: "token", id: token.id, dx: world.x - token.x, dy: world.y - token.y, moved: false };
      return;
    }

    const wall = playerView ? undefined : hitWall(world);
    if (wall) {
      onSelect({ type: "wall", id: wall.id });
      return;
    }

    onSelect(null);
    startPan();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = localPoint(e);
    const world = screenToWorld(screen, view);
    const drag = dragRef.current;

    if (!drag) {
      if (onAreaAim) onAreaAim(world, false);
      if (tool !== "select") setHover(snapPoint(world, e.shiftKey));
      else if (hover) setHover(null);
      return;
    }

    if (drag.kind === "pan") {
      setView((v) => ({ ...v, x: drag.viewX + screen.x - drag.startX, y: drag.viewY + screen.y - drag.startY }));
    } else if (drag.kind === "token") {
      drag.moved = true;
      onTokenMove(drag.id, { x: world.x - drag.dx, y: world.y - drag.dy }, false);
    } else if (drag.kind === "endpoint") {
      const p = snapPoint(world, e.shiftKey, drag.current);
      const prev = drag.current;
      if (p.x === prev.x && p.y === prev.y) return;
      // Sposta insieme tutti i vertici coincidenti, per non spezzare le polilinee.
      const move = (q: Point) => (q.x === prev.x && q.y === prev.y ? { ...p } : q);
      const next = walls.map((w) => ({ ...w, a: move(w.a), b: move(w.b) }));
      drag.current = p;
      onWallsChange(next, drag.before);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (drag?.kind === "token" && drag.moved) {
      const token = tokens.find((t) => t.id === drag.id);
      if (!token) return;
      const p = snap && !e.shiftKey ? snapTokenCenter(token, token.size, map) : { x: token.x, y: token.y };
      onTokenMove(drag.id, p, true);
    }
  };

  const cursor = spaceDown
    ? "grab"
    : onAreaAim || tool !== "select"
      ? "crosshair"
      : "default";

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, cursor }}
        className="block touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={endChain}
      />
    </div>
  );
}
