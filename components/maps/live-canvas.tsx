"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GameMap, MapToken, MapWall } from "@/lib/db/types";
import type { LiveViewState } from "@/lib/live/state";
import { distance, midpoint, type Point, type VisionArea } from "@/lib/maps/geometry";
import { decodeFog } from "@/lib/maps/fog";
import {
  DOOR_ICON_PX,
  drawDoorIcons,
  drawGrid,
  drawLiveFog,
  drawTokens,
  fogMaskCanvas,
  screenToWorld,
  type View,
} from "@/lib/maps/render";
import { drawAreas, type AreaOverlay } from "@/lib/maps/render-area";

export interface LiveCanvasHandle {
  fit: () => void;
  centerOn: (p: Point, cellsAcross?: number) => void;
  /** Ricentra solo se il punto esce dalla zona centrale dello schermo. */
  ensureVisible: (p: Point) => void;
}

const TAP_SLOP_PX = 8;

/** Misura da mostrare: casella evidenziata, linea dalla pedina ed etichetta. */
export interface MeasureOverlay {
  from: Point;
  cell: { col: number; row: number };
  label: string;
}

type Gesture =
  | { kind: "pan"; startX: number; startY: number; viewX: number; viewY: number; moved: boolean; downAt: Point }
  | { kind: "token"; id: string; moved: boolean; downAt: Point }
  | { kind: "pinch"; startDist: number; startScale: number; startMid: Point; viewX: number; viewY: number };

/**
 * Mappa in sola lettura per telefoni e proiettore: mostra lo stato calcolato dal
 * server (visione, nebbia esplorata, token visibili, porte) e gestisce i gesti.
 */
export function LiveCanvas({
  state,
  selectedTokenId,
  turnTokenIds,
  measure,
  areaOverlays,
  exploredReveal = 0.5,
  onTokenTap,
  onTokenDrop,
  onDoorTap,
  onMapTap,
  handleRef,
  className,
}: {
  state: LiveViewState;
  selectedTokenId?: string | null;
  /** Token di chi è di turno in combattimento. */
  turnTokenIds?: string[];
  measure?: MeasureOverlay | null;
  /** Aree d'effetto da disegnare (in attesa o in anteprima). */
  areaOverlays?: AreaOverlay[];
  exploredReveal?: number;
  onTokenTap?: (id: string) => void;
  /** Rilascio di una propria pedina trascinata: il server deciderà se è valido. */
  onTokenDrop?: (id: string, world: Point) => void;
  onDoorTap?: (id: string) => void;
  onMapTap?: (world: Point) => void;
  handleRef?: React.MutableRefObject<LiveCanvasHandle | null>;
  className?: string;
}) {
  const map = state.map!;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 0.2 });
  const [loadedBg, setLoadedBg] = useState<{ url: string; img: HTMLImageElement } | null>(null);
  const [imageTick, setImageTick] = useState(0);
  const [dragPos, setDragPos] = useState<{ id: string; p: Point } | null>(null);
  const imagesRef = useRef(new Map<string, HTMLImageElement>());
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const fittedFor = useRef<string | null>(null);

  const bgImage = loadedBg && loadedBg.url === map.image_url ? loadedBg.img : null;

  // --- dati derivati -----------------------------------------------------------
  const areas: VisionArea[] = useMemo(
    () =>
      state.areas.map((a) => ({
        tokenId: "",
        origin: a.origin,
        radius: a.radius ?? Infinity,
        polygon: a.polygon,
      })),
    [state.areas],
  );

  const explored = useMemo(() => {
    const fog = decodeFog(state.fog);
    if (!fog || typeof document === "undefined") return null;
    return { canvas: fogMaskCanvas(fog), width: fog.cols * fog.cell, height: fog.rows * fog.cell };
  }, [state.fog]);

  const doors: MapWall[] = useMemo(
    () => state.doors.map((d) => ({ id: d.id, a: d.a, b: d.b, kind: "door", doorState: d.doorState })),
    [state.doors],
  );

  const tokens: MapToken[] = useMemo(
    () =>
      state.tokens.map((t) => {
        const p = dragPos?.id === t.id ? dragPos.p : t;
        return {
          ...t,
          x: p.x,
          y: p.y,
          map_id: map.id,
          campaign_id: "",
          character_id: null,
          npc_id: null,
          vision_enabled: false,
          vision_range: null,
          darkvision_range: 0,
          hidden: false,
          monster_id: null,
          hp_current: null,
          hp_max: null,
          hp_temp: 0,
          conditions: [],
          created_at: "",
          updated_at: "",
        };
      }),
    [state.tokens, dragPos, map.id],
  );

  const statusById = useMemo(() => new Map(state.tokens.map((t) => [t.id, t.status])), [state.tokens]);
  const mineIds = useMemo(() => new Set(state.tokens.filter((t) => t.mine).map((t) => t.id)), [state.tokens]);
  const turnKey = (turnTokenIds ?? []).join(",");
  const turnIds = useMemo(() => new Set(turnKey ? turnKey.split(",") : []), [turnKey]);

  // --- dimensioni e vista ----------------------------------------------------------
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
    const scale = Math.min(size.width / map.width, size.height / map.height) * 0.98;
    setView({ scale, x: (size.width - map.width * scale) / 2, y: (size.height - map.height * scale) / 2 });
  }, [size.width, size.height, map.width, map.height]);

  const centerOn = useCallback(
    (p: Point, cellsAcross = 9) => {
      if (!size.width || !size.height) return;
      const scale = Math.min(4, Math.max(0.05, size.width / (cellsAcross * map.grid_size)));
      setView({ scale, x: size.width / 2 - p.x * scale, y: size.height / 2 - p.y * scale });
    },
    [size.width, size.height, map.grid_size],
  );

  const ensureVisible = useCallback(
    (p: Point) => {
      setView((v) => {
        const sx = p.x * v.scale + v.x;
        const sy = p.y * v.scale + v.y;
        const mx = size.width * 0.2;
        const my = size.height * 0.2;
        if (sx >= mx && sx <= size.width - mx && sy >= my && sy <= size.height - my) return v;
        return { ...v, x: size.width / 2 - p.x * v.scale, y: size.height / 2 - p.y * v.scale };
      });
    },
    [size.width, size.height],
  );

  useEffect(() => {
    if (handleRef) handleRef.current = { fit, centerOn, ensureVisible };
  }, [fit, centerOn, ensureVisible, handleRef]);

  // Al cambio di mappa: adatta la vista (il genitore può poi centrare su una pedina).
  useEffect(() => {
    if (size.width && size.height && fittedFor.current !== map.id) {
      fittedFor.current = map.id;
      fit();
    }
  }, [fit, map.id, size.width, size.height]);

  // --- immagini --------------------------------------------------------------------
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
    for (const t of state.tokens) {
      if (!t.image_url || imagesRef.current.has(t.image_url)) continue;
      const img = new Image();
      img.onload = () => setImageTick((n) => n + 1);
      img.src = t.image_url;
      imagesRef.current.set(t.image_url, img);
    }
  }, [state.tokens]);

  // --- disegno -----------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(size.width * dpr) || canvas.height !== Math.round(size.height * dpr)) {
      canvas.width = Math.round(size.width * dpr);
      canvas.height = Math.round(size.height * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const frame = requestAnimationFrame(() => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#060504";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.x, dpr * view.y);
      ctx.imageSmoothingQuality = "high";
      if (bgImage) ctx.drawImage(bgImage, 0, 0, map.width, map.height);
      else {
        ctx.fillStyle = "#2a221b";
        ctx.fillRect(0, 0, map.width, map.height);
      }
      drawGrid(ctx, map as unknown as GameMap, view, size);

      fogRef.current ??= document.createElement("canvas");
      drawLiveFog(ctx, fogRef.current, areas, explored, view, dpr, exploredReveal);

      drawDoorIcons(ctx, doors, view, false);

      // misura: casella e linea (sotto i token)
      const g = map.grid_size;
      const mcx = measure ? map.grid_offset_x + (measure.cell.col + 0.5) * g : 0;
      const mcy = measure ? map.grid_offset_y + (measure.cell.row + 0.5) * g : 0;
      if (measure) {
        ctx.save();
        ctx.fillStyle = "rgba(56,189,248,0.22)";
        ctx.strokeStyle = "rgba(56,189,248,0.95)";
        ctx.lineWidth = 2.5 / view.scale;
        ctx.beginPath();
        ctx.rect(mcx - g / 2, mcy - g / 2, g, g);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([10 / view.scale, 7 / view.scale]);
        ctx.beginPath();
        ctx.moveTo(measure.from.x, measure.from.y);
        ctx.lineTo(mcx, mcy);
        ctx.stroke();
        ctx.restore();
      }

      if (areaOverlays?.length) drawAreas(ctx, areaOverlays, map, view);

      drawTokens(ctx, tokens, map as unknown as GameMap, view, {
        images: imagesRef.current,
        selectedId: selectedTokenId ?? null,
        viewerIds: mineIds,
        fogMode: "dm",
        areas: [],
        hasVision: false,
        hpOf: (t) => {
          const status = statusById.get(t.id);
          return status ? { status } : null;
        },
        turnIds,
      });

      // etichetta della misura (sopra i token, dimensione fissa sullo schermo)
      if (measure) {
        const fs = 15 / view.scale;
        ctx.save();
        ctx.font = `700 ${fs}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const w = ctx.measureText(measure.label).width + 16 / view.scale;
        const h = fs + 12 / view.scale;
        const ly = mcy - g / 2 - h / 2 - 6 / view.scale;
        ctx.fillStyle = "rgba(8,47,73,0.92)";
        ctx.strokeStyle = "rgba(56,189,248,0.95)";
        ctx.lineWidth = 1.5 / view.scale;
        ctx.beginPath();
        ctx.roundRect(mcx - w / 2, ly - h / 2, w, h, 8 / view.scale);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.fillText(measure.label, mcx, ly + 1 / view.scale);
        ctx.restore();
      }

      // trascinamento: linea dal punto di partenza
      if (dragPos) {
        const from = state.tokens.find((t) => t.id === dragPos.id);
        if (from) {
          ctx.save();
          ctx.setLineDash([8 / view.scale, 6 / view.scale]);
          ctx.strokeStyle = "rgba(245,196,106,0.9)";
          ctx.lineWidth = 3 / view.scale;
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(dragPos.p.x, dragPos.p.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [size, view, map, bgImage, imageTick, areas, explored, doors, tokens, selectedTokenId, mineIds, statusById, dragPos, state.tokens, exploredReveal, measure, turnIds, areaOverlays]);

  // --- gesti ---------------------------------------------------------------------------
  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const hitToken = (world: Point, onlyMine: boolean) => {
    for (let i = state.tokens.length - 1; i >= 0; i--) {
      const t = state.tokens[i];
      if (onlyMine && !t.mine) continue;
      // area di tocco generosa: almeno ~22px sullo schermo
      const r = Math.max((t.size * map.grid_size) / 2, 22 / view.scale);
      if (distance(world, t) <= r) return t;
    }
    return undefined;
  };

  const hitDoor = (world: Point) => {
    const tol = Math.max(DOOR_ICON_PX, 28) / 2 / view.scale;
    return state.doors.find((d) => {
      const m = midpoint(d);
      return Math.abs(world.x - m.x) <= tol && Math.abs(world.y - m.y) <= tol;
    });
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    gesture.current = {
      kind: "pinch",
      startDist: Math.max(1, distance(a, b)),
      startScale: view.scale,
      startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      viewX: view.x,
      viewY: view.y,
    };
    setDragPos(null);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) return startPinch();
    if (pointers.current.size > 2) return;

    const world = screenToWorld(p, view);
    const mine = onTokenDrop && !hitDoor(world) ? hitToken(world, true) : undefined;
    gesture.current = mine
      ? { kind: "token", id: mine.id, moved: false, downAt: p }
      : { kind: "pan", startX: p.x, startY: p.y, viewX: view.x, viewY: view.y, moved: false, downAt: p };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;

    if (g.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = Math.min(6, Math.max(0.02, (g.startScale * distance(a, b)) / g.startDist));
      const k = scale / g.startScale;
      setView({
        scale,
        x: mid.x - (g.startMid.x - g.viewX) * k,
        y: mid.y - (g.startMid.y - g.viewY) * k,
      });
      return;
    }
    if (g.kind === "pan") {
      if (!g.moved && distance(p, g.downAt) < TAP_SLOP_PX) return;
      g.moved = true;
      setView((v) => ({ ...v, x: g.viewX + p.x - g.startX, y: g.viewY + p.y - g.startY }));
    } else if (g.kind === "token") {
      if (!g.moved && distance(p, g.downAt) < TAP_SLOP_PX) return;
      g.moved = true;
      setDragPos({ id: g.id, p: screenToWorld(p, view) });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointers.current.get(e.pointerId) ?? local(e);
    pointers.current.delete(e.pointerId);
    const g = gesture.current;

    if (g?.kind === "pinch") {
      // Si torna a un dito: riparte una panoramica senza "salti".
      if (pointers.current.size === 1) {
        const [q] = [...pointers.current.values()];
        gesture.current = { kind: "pan", startX: q.x, startY: q.y, viewX: view.x, viewY: view.y, moved: true, downAt: q };
      } else gesture.current = null;
      return;
    }
    if (pointers.current.size > 0) return;
    gesture.current = null;
    if (!g) return;

    const world = screenToWorld(p, view);
    if (g.kind === "token") {
      setDragPos(null);
      if (g.moved) onTokenDrop?.(g.id, world);
      else onTokenTap?.(g.id);
      return;
    }
    if (g.moved) return;
    // tocco semplice
    const door = hitDoor(world);
    if (door && onDoorTap) return onDoorTap(door.id);
    const token = hitToken(world, false);
    if (token && onTokenTap) return onTokenTap(token.id);
    onMapTap?.(world);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      setView((v) => {
        const scale = Math.min(6, Math.max(0.02, v.scale * Math.pow(1.0015, -e.deltaY)));
        const k = scale / v.scale;
        return { scale, x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k };
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div ref={containerRef} className={className ?? "relative h-full w-full overflow-hidden"}>
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className="block touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
          setDragPos(null);
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
    </div>
  );
}
