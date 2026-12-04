"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  ArrowLeft,
  BrickWall,
  DoorClosed,
  Eye,
  Ghost,
  KeyRound,
  Lock,
  LockOpen,
  Magnet,
  MonitorPlay,
  Radio,
  RotateCcw,
  Maximize,
  MousePointer2,
  ScanEye,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { Character, GameMap, Location, MapToken, MapWall } from "@/lib/db/types";
import { hpStatus } from "@/lib/rules/dnd5e/hp";
import type { TokenHpDisplay } from "@/lib/maps/render";
import type { PartyHp } from "@/lib/live/state";
import type { MonsterOption, NpcOption, SrdOption } from "./map-panels";
import { computeVision, isDoor, snapTokenCenter, type Point } from "@/lib/maps/geometry";
import type { FogMode } from "@/lib/maps/render";
import { useAutosave, type AutosaveStatus } from "@/lib/hooks/use-autosave";
import { AutosaveIndicator } from "@/components/ui/autosave-indicator";
import { useLiveStream } from "@/lib/live/use-live";
import type { DmLiveChannel } from "@/lib/live/state";
import { cn } from "@/lib/utils";
import {
  resetMapFog,
  saveMapWalls,
  setActiveMap,
  updateMapSettings,
  updateMapToken,
  type MapSettingsPatch,
  type TokenPatch,
} from "../actions";
import { MapCanvas, type MapCanvasHandle, type Selection, type Tool } from "./map-canvas";
import { MapPanels } from "./map-panels";
import type { EncounterOption } from "./combat-panel";
import type { DmCombatState } from "@/lib/combat/types";
import { effectiveScale, type MapScale } from "@/lib/maps/scale";
import { affectedTokens, areaCells, placeArea } from "@/lib/combat/area";
import { cellMetres } from "@/lib/combat/attack";
import type { AreaOverlay } from "@/lib/maps/render-area";
import type { DmAreaDraft } from "./area-panel";

export type MapSettings = Omit<GameMap, "walls" | "created_at" | "updated_at" | "id" | "campaign_id">;

const TOOLS: { id: Tool; label: string; icon: LucideIcon; key: string }[] = [
  { id: "select", label: "Seleziona / sposta", icon: MousePointer2, key: "v" },
  { id: "wall", label: "Muro", icon: BrickWall, key: "w" },
  { id: "door", label: "Porta", icon: DoorClosed, key: "d" },
  { id: "secret", label: "Porta segreta", icon: KeyRound, key: "s" },
  { id: "window", label: "Finestra", icon: AppWindow, key: "f" },
  { id: "invisible", label: "Muro invisibile (blocca solo il movimento)", icon: Ghost, key: "i" },
];

const HISTORY_LIMIT = 50;

function worstStatus(...statuses: AutosaveStatus[]): AutosaveStatus {
  for (const s of ["error", "pending", "saved"] as const) if (statuses.includes(s)) return s;
  return "idle";
}

export function MapEditor({
  campaignId,
  initialMap,
  initialTokens,
  characters,
  npcs,
  monsters,
  srd,
  locations,
  initiallyActive,
  playerCharacterIds,
  campaignScale,
  encounters,
}: {
  campaignId: string;
  initialMap: GameMap;
  initiallyActive: boolean;
  /** Scala predefinita della campagna (la mappa può sovrascriverla). */
  campaignScale: MapScale;
  /** Personaggi controllati da un giocatore (le loro pedine si muovono dai telefoni). */
  playerCharacterIds: string[];
  initialTokens: MapToken[];
  characters: Pick<Character, "id" | "name" | "image_url">[];
  npcs: NpcOption[];
  monsters: MonsterOption[];
  srd: SrdOption[];
  locations: Pick<Location, "id" | "name">[];
  encounters: EncounterOption[];
}) {
  const mapId = initialMap.id;
  const [map, setMap] = useState<GameMap>(initialMap);
  const [walls, setWalls] = useState<MapWall[]>(initialMap.walls ?? []);
  const [tokens, setTokens] = useState<MapToken[]>(initialTokens);
  const [tool, setTool] = useState<Tool>("select");
  const [snap, setSnap] = useState(true);
  const [selection, setSelection] = useState<Selection>(null);
  const [viewerIds, setViewerIds] = useState<Set<string>>(new Set());
  const [fogMode, setFogMode] = useState<FogMode>("dm");
  const [isActive, setIsActive] = useState(initiallyActive);
  const [liveBusy, setLiveBusy] = useState(false);
  const historyRef = useRef<MapWall[][]>([]);
  const canvasHandle = useRef<MapCanvasHandle | null>(null);
  const draggingTokenRef = useRef<string | null>(null);
  const lastLocalWallChange = useRef(0);

  // --- salvataggi --------------------------------------------------------------
  const wallsSave = useAutosave((w: MapWall[]) => saveMapWalls(campaignId, mapId, w), 800);
  const settingsSave = useAutosave(
    (patch: MapSettingsPatch) => updateMapSettings(campaignId, mapId, patch),
    700,
  );

  const pendingTokenPatches = useRef(new Map<string, TokenPatch>());
  const tokensSave = useAutosave(async () => {
    const entries = [...pendingTokenPatches.current.entries()];
    pendingTokenPatches.current.clear();
    await Promise.all(entries.map(([id, patch]) => updateMapToken(campaignId, id, patch)));
  }, 600);

  const status = worstStatus(wallsSave.status, settingsSave.status, tokensSave.status);

  // --- muri ---------------------------------------------------------------------
  const commitWalls = useCallback(
    (next: MapWall[], before: MapWall[]) => {
      const h = historyRef.current;
      if (h[h.length - 1] !== before) {
        h.push(before);
        if (h.length > HISTORY_LIMIT) h.shift();
      }
      lastLocalWallChange.current = Date.now();
      setWalls(next);
      wallsSave.save(next);
    },
    [wallsSave],
  );

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    setWalls(prev);
    wallsSave.save(prev);
    setSelection((s) => (s?.type === "wall" && !prev.some((w) => w.id === s.id) ? null : s));
  }, [wallsSave]);

  const toggleDoor = useCallback(
    (id: string) => {
      const next = walls.map((w) =>
        w.id === id && isDoor(w) && w.doorState !== "locked"
          ? { ...w, doorState: w.doorState === "open" ? ("closed" as const) : ("open" as const) }
          : w,
      );
      lastLocalWallChange.current = Date.now();
      setWalls(next);
      wallsSave.save(next, 300);
    },
    [walls, wallsSave],
  );

  // --- impostazioni mappa -----------------------------------------------------
  const mapRef = useRef(map);
  const updateSettings = useCallback(
    (patch: MapSettingsPatch, immediate = false) => {
      {
        const next = { ...mapRef.current, ...patch } as GameMap;
        mapRef.current = next;
        setMap(next);
        const full: MapSettingsPatch = {
          name: next.name,
          location_id: next.location_id,
          image_url: next.image_url,
          width: next.width,
          height: next.height,
          grid_size: next.grid_size,
          grid_offset_x: next.grid_offset_x,
          grid_offset_y: next.grid_offset_y,
          grid_distance: next.grid_distance,
          grid_units: next.grid_units,
          grid_color: next.grid_color,
          grid_alpha: next.grid_alpha,
          grid_visible: next.grid_visible,
          global_light: next.global_light,
          movement_locked: next.movement_locked,
        };
        if (!full.name?.trim()) delete full.name;
        if (immediate) settingsSave.saveNow(full);
        else settingsSave.save(full);
      }
    },
    [settingsSave],
  );

  // --- token -----------------------------------------------------------------
  const patchToken = useCallback(
    (id: string, patch: TokenPatch, delay?: number) => {
      setTokens((ts) => ts.map((t) => (t.id === id ? ({ ...t, ...patch } as MapToken) : t)));
      const prev = pendingTokenPatches.current.get(id) ?? {};
      pendingTokenPatches.current.set(id, { ...prev, ...patch });
      tokensSave.save(undefined as never, delay);
    },
    [tokensSave],
  );

  const moveToken = useCallback(
    (id: string, p: Point, final: boolean) => {
      draggingTokenRef.current = final ? null : id;
      if (final) patchToken(id, { x: p.x, y: p.y }, 150);
      else setTokens((ts) => ts.map((t) => (t.id === id ? { ...t, x: p.x, y: p.y } : t)));
    },
    [patchToken],
  );

  const toggleViewer = useCallback((id: string) => {
    setViewerIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // --- visione ---------------------------------------------------------------
  const viewers = useMemo(() => tokens.filter((t) => viewerIds.has(t.id)), [tokens, viewerIds]);
  const areas = useMemo(() => computeVision(map, walls, viewers), [map, walls, viewers]);

  // --- aggiornamenti live (pedine mosse dai giocatori, porte aperte) ------------------
  const live = useLiveStream<DmLiveChannel>(`/api/live/${campaignId}?view=dm&map=${mapId}`);
  useEffect(() => {
    const d = live.data;
    if (!d) return;
    const pending = pendingTokenPatches.current;
    setTokens((local) => {
      const byId = new Map(local.map((t) => [t.id, t]));
      return d.tokens.map((remote) => {
        const mine = byId.get(remote.id);
        // modifiche locali non ancora salvate o pedina in trascinamento: vince il locale
        if (mine && (pending.has(remote.id) || draggingTokenRef.current === remote.id)) return mine;
        return remote;
      });
    });
    // Stato delle porte: ignorato subito dopo una modifica locale ai muri non ancora salvata.
    if (Date.now() - lastLocalWallChange.current > 1500) {
      const states = new Map(d.doors.map((x) => [x.id, x.doorState]));
      setWalls((ws) => {
        let changed = false;
        const next = ws.map((w) => {
          const st = states.get(w.id);
          if (st && isDoor(w) && w.doorState !== st) {
            changed = true;
            return { ...w, doorState: st };
          }
          return w;
        });
        return changed ? next : ws;
      });
    }
  }, [live.data]);

  // --- combattimento: stato del tracker e token di turno -----------------------------
  const combatState: DmCombatState | null = live.data?.combat ?? null;
  const turnIds = useMemo(() => {
    const c = combatState?.combat;
    if (!c || c.status !== "active" || !c.current_turn) return new Set<string>();
    return new Set(
      combatState.combatants
        .filter((x) => x.turn_key === c.current_turn && !x.defeated && x.token_id)
        .map((x) => x.token_id!),
    );
  }, [combatState]);

  // --- aree d'effetto: bozza del DM (anteprima sulla mappa) e aree in attesa ----------
  const [areaDraft, setAreaDraft] = useState<DmAreaDraft | null>(null);
  const areaPreview = useMemo(() => {
    if (!areaDraft?.aim) return null;
    const caster = areaDraft.casterId ? combatState?.combatants.find((c) => c.id === areaDraft.casterId) : undefined;
    const tok = caster?.token_id ? tokens.find((t) => t.id === caster.token_id) : undefined;
    const geometry = placeArea(areaDraft, tok ?? null, areaDraft.aim, map, cellMetres(effectiveScale(map, campaignScale)));
    const cells = areaCells(geometry, map, walls);
    // Solo i partecipanti allo scontro possono essere colpiti (come sul server).
    const targets = affectedTokens(cells, tokens, map)
      .filter((t) => !(geometry.shape === "emanation" && t.id === tok?.id))
      .flatMap((t) => {
        const c = combatState?.combatants.find((x) => x.token_id === t.id && !x.defeated);
        return c ? [{ id: t.id, name: c.name, pc: c.kind === "pc" }] : [];
      });
    return { geometry, cells, targets };
  }, [areaDraft, combatState, tokens, map, walls, campaignScale]);
  const areaOverlays: AreaOverlay[] = useMemo(() => {
    const list: AreaOverlay[] = (combatState?.areas ?? []).flatMap((a) => (a.geometry ? [{ geometry: a.geometry, label: a.name }] : []));
    if (areaPreview && areaDraft) list.push({ geometry: areaPreview.geometry, cells: areaPreview.cells, preview: true, label: areaDraft.name });
    return list;
  }, [combatState?.areas, areaPreview, areaDraft]);

  async function toggleActive() {
    setLiveBusy(true);
    try {
      await setActiveMap(campaignId, isActive ? null : mapId);
      setIsActive(!isActive);
    } finally {
      setLiveBusy(false);
    }
  }

  const playerIds = useMemo(() => new Set(playerCharacterIds), [playerCharacterIds]);

  // PF sui token: barre per mostri/NPC (istanza) e personaggi (scheda).
  const party = useMemo<Record<string, PartyHp>>(() => live.data?.party ?? {}, [live.data]);
  const hpOf = useCallback(
    (t: MapToken): TokenHpDisplay | null => {
      if (t.character_id) {
        const ch = party[t.character_id];
        if (!ch) return null;
        return {
          status: hpStatus({ current: ch.hp_current, max: ch.hp_max, deathSaves: ch.death_saves }),
          fraction: ch.hp_max ? ch.hp_current / ch.hp_max : 0,
        };
      }
      if (t.hp_max == null) return null;
      const current = t.hp_current ?? t.hp_max;
      return { status: hpStatus({ current, max: t.hp_max }), fraction: t.hp_max ? current / t.hp_max : 0 };
    },
    [party],
  );

  // --- scorciatoie da tastiera ------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Frecce: sposta il token selezionato di una cella (con Shift di 1/10 di cella, senza aggancio).
      const ARROWS: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const dir = ARROWS[e.key];
      if (dir && selection?.type === "token") {
        const token = tokens.find((t) => t.id === selection.id);
        if (!token) return;
        e.preventDefault();
        const step = e.shiftKey ? map.grid_size / 10 : map.grid_size;
        const target = { x: token.x + dir[0] * step, y: token.y + dir[1] * step };
        const p = e.shiftKey ? target : snapTokenCenter(target, token.size, map);
        patchToken(token.id, { x: p.x, y: p.y }, 400);
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && selection?.type === "wall") {
        e.preventDefault();
        commitWalls(
          walls.filter((w) => w.id !== selection.id),
          walls,
        );
        setSelection(null);
        return;
      }
      if (e.key === "Escape" && tool === "select") setSelection(null);
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, selection, walls, commitWalls, tool, tokens, map, patchToken]);

  return (
    <div className="-mx-4 -my-6 flex h-[calc(100dvh-3.5rem)] min-h-[480px] flex-col sm:-mx-6 lg:-mx-10 lg:-my-10 lg:h-dvh">
      {/* intestazione */}
      <div className="flex shrink-0 items-center gap-3 border-b border-border bg-surface/80 px-4 py-2 backdrop-blur">
        <Link
          href={`/campaigns/${campaignId}/maps`}
          className="inline-flex size-8 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text"
          aria-label="Torna alle mappe"
        >
          <ArrowLeft size={18} />
        </Link>
        <h1 className="min-w-0 truncate font-display text-lg font-semibold text-text">{map.name}</h1>
        <AutosaveIndicator status={status} className="ml-auto" />
        <div className="flex shrink-0 items-center gap-1.5">
          <HeaderButton
            icon={Radio}
            active={isActive}
            disabled={liveBusy}
            onClick={() => void toggleActive()}
            label={isActive ? "In gioco" : "Metti in gioco"}
            title={
              isActive
                ? "Questa mappa è sul proiettore e sui telefoni. Clicca per toglierla."
                : "Mostra questa mappa sul proiettore e sui telefoni dei giocatori"
            }
          />
          <HeaderButton
            icon={map.movement_locked ? Lock : LockOpen}
            active={map.movement_locked}
            onClick={() => updateSettings({ movement_locked: !map.movement_locked }, true)}
            label={map.movement_locked ? "Movimenti bloccati" : "Blocca movimenti"}
            title="Impedisce ai giocatori di muovere le pedine"
          />
          <HeaderButton
            icon={RotateCcw}
            onClick={() => {
              if (window.confirm("Azzerare le zone esplorate? Resterà visibile solo ciò che il gruppo vede ora.")) {
                void resetMapFog(campaignId, mapId);
              }
            }}
            label="Azzera nebbia"
            title="Cancella le zone già esplorate dal gruppo"
          />
          <a
            href={`/table/${campaignId}`}
            target="loremaster-table"
            title="Apri la vista per il proiettore in una nuova finestra (trascinala sul secondo schermo)"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-sm text-text hover:bg-surface-2"
          >
            <MonitorPlay size={15} />
            <span className="hidden xl:inline">Vista tavolo</span>
          </a>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* area mappa */}
        <div className="relative min-w-0 flex-1 bg-[#0d0a08]">
          <MapCanvas
            map={map}
            walls={walls}
            tokens={tokens}
            tool={tool}
            snap={snap}
            selection={selection}
            onSelect={setSelection}
            areas={areas}
            viewerIds={viewerIds}
            fogMode={fogMode}
            onWallsChange={commitWalls}
            onTokenMove={moveToken}
            onDoorToggle={toggleDoor}
            handleRef={canvasHandle}
            hpOf={hpOf}
            turnIds={turnIds}
            areaOverlays={areaOverlays}
            onAreaAim={
              areaDraft
                ? (p, final) =>
                    setAreaDraft((d) => (!d ? d : final ? { ...d, aim: p, fixed: true } : d.fixed ? d : { ...d, aim: p }))
                : undefined
            }
          />

          {/* toolbar flottante */}
          <div className="absolute left-3 top-3 flex flex-col gap-1 rounded-xl border border-white/10 bg-black/70 p-1 shadow-pop backdrop-blur">
            {TOOLS.map((t) => (
              <ToolButton
                key={t.id}
                icon={t.icon}
                label={`${t.label} (${t.key.toUpperCase()})`}
                active={tool === t.id}
                onClick={() => setTool(t.id)}
              />
            ))}
            <div className="my-1 h-px bg-white/10" />
            <ToolButton
              icon={Magnet}
              label={snap ? "Aggancio alla griglia attivo (Shift per ignorarlo)" : "Aggancio alla griglia disattivo"}
              active={snap}
              onClick={() => setSnap((s) => !s)}
            />
            <ToolButton icon={Undo2} label="Annulla modifica muri (Ctrl+Z)" onClick={undo} />
            <ToolButton icon={Maximize} label="Adatta alla finestra" onClick={() => canvasHandle.current?.fit()} />
          </div>

          {viewerIds.size > 0 ? (
            <div className="absolute right-3 top-3 flex items-center gap-1 rounded-xl border border-white/10 bg-black/70 p-1 text-xs text-white shadow-pop backdrop-blur">
              <button
                type="button"
                onClick={() => setFogMode("dm")}
                className={cn("flex items-center gap-1.5 rounded-lg px-2.5 py-1.5", fogMode === "dm" ? "bg-white/15" : "text-white/70 hover:text-white")}
              >
                <Eye size={14} /> Vista DM
              </button>
              <button
                type="button"
                onClick={() => setFogMode("player")}
                className={cn("flex items-center gap-1.5 rounded-lg px-2.5 py-1.5", fogMode === "player" ? "bg-white/15" : "text-white/70 hover:text-white")}
              >
                <ScanEye size={14} /> Anteprima giocatore
              </button>
              <button
                type="button"
                onClick={() => setViewerIds(new Set())}
                className="rounded-lg px-2.5 py-1.5 text-white/70 hover:text-white"
              >
                Esci
              </button>
            </div>
          ) : null}

          <p className="pointer-events-none absolute bottom-2 left-3 hidden text-[11px] text-white/50 md:block">
            Rotella: zoom · Trascina sul vuoto / Spazio / tasto centrale: sposta · Clic su una porta: apri/chiudi · Frecce: muovi il token selezionato
            {tool !== "select" ? " · Clic per aggiungere punti, Esc / doppio clic / tasto destro per terminare" : ""}
          </p>
        </div>

        {/* pannello laterale */}
        <aside className="hidden w-[320px] shrink-0 overflow-y-auto border-l border-border bg-surface md:block">
          <MapPanels
            campaignId={campaignId}
            map={map}
            walls={walls}
            tokens={tokens}
            characters={characters}
            npcs={npcs}
            monsters={monsters}
            srd={srd}
            party={party}
            locations={locations}
            selection={selection}
            setSelection={setSelection}
            viewerIds={viewerIds}
            toggleViewer={toggleViewer}
            playerCharacterIds={playerIds}
            campaignScale={campaignScale}
            updateSettings={updateSettings}
            commitWalls={commitWalls}
            setTokens={setTokens}
            patchToken={patchToken}
            viewCenter={() => canvasHandle.current?.center() ?? { x: map.width / 2, y: map.height / 2 }}
            fitView={() => requestAnimationFrame(() => canvasHandle.current?.fit())}
            combat={combatState}
            encounters={encounters}
            areaDraft={areaDraft}
            setAreaDraft={setAreaDraft}
            areaTargets={areaPreview?.targets ?? null}
          />
        </aside>
      </div>
    </div>
  );
}

function HeaderButton({
  icon: Icon,
  label,
  title,
  active,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm transition-colors disabled:opacity-50",
        active
          ? "border-accent bg-accent text-on-accent"
          : "border-border bg-surface text-text hover:bg-surface-2",
      )}
    >
      <Icon size={15} />
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
}

function ToolButton({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg transition-colors",
        active ? "bg-accent text-on-accent" : "text-white/75 hover:bg-white/10 hover:text-white",
      )}
    >
      <Icon size={18} />
    </button>
  );
}
