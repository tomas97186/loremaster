"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  Crosshair,
  Expand,
  Lock,
  LogOut,
  Move,
  Ruler,
  X,
  type LucideIcon,
} from "lucide-react";
import type { LiveViewState, PlayerLiveState } from "@/lib/live/state";
import { useLiveStream } from "@/lib/live/use-live";
import type { Point } from "@/lib/maps/geometry";
import { LiveCanvas, type LiveCanvasHandle, type MeasureOverlay } from "@/components/maps/live-canvas";
import { cellAt, cellCenter, cellsFromToken, formatDistance } from "@/lib/maps/scale";
import { signOut } from "@/app/(auth)/actions";
import { cn } from "@/lib/utils";
import { movePlayerToken, togglePlayerDoor, type PlayResult } from "../actions";
import { CharacterSheet, useSheetStream } from "@/components/sheet/character-sheet";
import { InitiativeDock, PlayerCombat } from "@/components/combat/player-combat";
import { AreaPlacementBar, useAreaPreview, type AreaPlacement } from "@/components/combat/area-placement";
import type { AreaOverlay } from "@/lib/maps/render-area";
import type { PublicCombatState } from "@/lib/combat/types";

export interface PlayerCharacter {
  id: string;
  name: string;
  image_url: string | null;
  race: string | null;
  class: string | null;
  level: number | null;
  player_name: string | null;
}

const DIRS: { dx: number; dy: number; icon: LucideIcon; label: string }[] = [
  { dx: -1, dy: -1, icon: ArrowUpLeft, label: "Nord-ovest" },
  { dx: 0, dy: -1, icon: ArrowUp, label: "Nord" },
  { dx: 1, dy: -1, icon: ArrowUpRight, label: "Nord-est" },
  { dx: -1, dy: 0, icon: ArrowLeft, label: "Ovest" },
  { dx: 0, dy: 0, icon: Crosshair, label: "Centra sulla pedina" },
  { dx: 1, dy: 0, icon: ArrowRight, label: "Est" },
  { dx: -1, dy: 1, icon: ArrowDownLeft, label: "Sud-ovest" },
  { dx: 0, dy: 1, icon: ArrowDown, label: "Sud" },
  { dx: 1, dy: 1, icon: ArrowDownRight, label: "Sud-est" },
];

/** Frecce della tastiera (utile anche da tablet/PC). */
const KEY_DIRS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

/** Oltre questo tempo una mossa senza risposta viene annullata, per non bloccare la coda. */
const ACTION_TIMEOUT_MS = 10_000;

export function PlayerView({
  campaignId,
  campaignName,
  characters,
  username,
  hasOtherCampaigns,
}: {
  campaignId: string;
  campaignName: string;
  characters: PlayerCharacter[];
  username: string;
  hasOtherCampaigns: boolean;
}) {
  const { data, status, revoked } = useLiveStream<PlayerLiveState>(`/api/live/${campaignId}?view=player`);
  const combatState: PublicCombatState | null = data?.combat ?? null;
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ id: string; p: Point } | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: "error" | "info" } | null>(null);
  const [placing, setPlacing] = useState<AreaPlacement | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [padOpen, setPadOpen] = useState(true);
  const [target, setTarget] = useState<{ col: number; row: number } | null>(null);
  const canvasHandle = useRef<LiveCanvasHandle | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const centeredFor = useRef<string | null>(null);

  // Ogni nuovo stato dal server sostituisce la posizione "ottimistica".
  const [lastData, setLastData] = useState(data);
  if (data !== lastData) {
    setLastData(data);
    setPending(null);
  }

  const myTokens = useMemo(() => (data?.tokens ?? []).filter((t) => t.mine), [data]);
  const activeToken = myTokens.find((t) => t.id === chosenId) ?? myTokens[0];
  const map = data?.map ?? null;
  const placementGrid = useMemo(
    () =>
      map
        ? {
            grid_size: map.grid_size,
            grid_offset_x: map.grid_offset_x,
            grid_offset_y: map.grid_offset_y,
            grid_distance: map.grid_distance,
            grid_units: map.grid_units,
          }
        : null,
    [map],
  );
  // Il piazzamento di un'area vale solo nel proprio turno.
  const activePlacing = placing && combatState?.myTurn ? placing : null;
  const areaPreview = useAreaPreview(activePlacing, data?.tokens ?? [], placementGrid);
  const areaOverlays: AreaOverlay[] = useMemo(() => {
    const list: AreaOverlay[] = (combatState?.areas ?? []).map((a) => ({
      geometry: a.geometry,
      label: a.caster_name ? `${a.name} · ${a.caster_name}` : a.name,
    }));
    if (areaPreview && activePlacing) {
      list.push({ geometry: areaPreview.geometry, cells: areaPreview.cells, preview: true, label: activePlacing.option.name });
    }
    return list;
  }, [combatState?.areas, areaPreview, activePlacing]);
  const inCombat = !!(combatState?.combat && map);
  // In combattimento la maniglia dell'iniziativa occupa il fondo: misura e croce salgono sopra.
  const bottomOffset = inCombat
    ? "bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+3.25rem)]"
    : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]";

  const view: LiveViewState | null = useMemo(() => {
    if (!data || !pending) return data;
    return { ...data, tokens: data.tokens.map((t) => (t.id === pending.id ? { ...t, ...pending.p } : t)) };
  }, [data, pending]);

  const shownToken = view?.tokens.find((t) => t.id === activeToken?.id);
  const character = characters.find((c) => c.name === shownToken?.name) ?? characters[0];

  // --- scheda del personaggio (canale live separato: arriva solo la propria) ----------
  const [sheetCharId, setSheetCharId] = useState<string | null>(null);
  const sheetCharacter = characters.find((c) => c.id === sheetCharId) ?? character;
  const { data: sheetState } = useSheetStream(campaignId, sheetCharacter?.id ?? null);
  const hp = sheetState?.character;

  // --- misura: distanza dalla pedina alla casella toccata (regola 5e: diagonale = 1 casella) ---
  const measureCells = map && shownToken && target ? cellsFromToken(shownToken, target, map) : null;
  const measureText =
    measureCells == null || !map
      ? null
      : measureCells === 0
        ? "Sei qui"
        : formatDistance(measureCells * map.grid_distance, map.grid_units);
  const measure: MeasureOverlay | null =
    shownToken && target && measureText ? { from: shownToken, cell: target, label: measureText } : null;

  // --- feedback -------------------------------------------------------------------
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const fail = useCallback((message: string, tone: "error" | "info" = "error") => {
    setToast({ text: message, tone });
    if (tone === "error") navigator.vibrate?.(80);
  }, []);

  // --- schermo sempre acceso (solo dove il browser lo consente, es. HTTPS) -----------
  useEffect(() => {
    type WakeLock = { release: () => Promise<void> };
    let lock: WakeLock | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<WakeLock> } };
    const request = () => {
      if (document.visibilityState !== "visible" || !nav.wakeLock) return;
      nav.wakeLock
        .request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => {});
    };
  }, []);

  // Centra la vista sulla pedina all'apertura di una nuova mappa.
  useEffect(() => {
    if (!map || !activeToken || centeredFor.current === map.id) return;
    centeredFor.current = map.id;
    requestAnimationFrame(() => canvasHandle.current?.centerOn(activeToken, 9));
  }, [map, activeToken]);

  // Segue la pedina quando si avvicina al bordo dello schermo.
  useEffect(() => {
    if (shownToken) canvasHandle.current?.ensureVisible(shownToken);
  }, [shownToken]);

  // --- azioni ------------------------------------------------------------------------
  const run = useCallback(
    (task: () => Promise<PlayResult>) => {
      // In coda: tocchi rapidi sulla croce vengono eseguiti uno alla volta.
      queue.current = queue.current.then(async () => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const timeout = new Promise<PlayResult>((resolve) => {
            timer = setTimeout(
              () => resolve({ ok: false, error: "Il tavolo non risponde: riprova." }),
              ACTION_TIMEOUT_MS,
            );
          });
          const res = await Promise.race([task(), timeout]);
          if (!res.ok) {
            setPending(null);
            fail(res.error);
          }
        } catch {
          setPending(null);
          fail("Connessione persa: ricarica la pagina.");
        } finally {
          clearTimeout(timer);
        }
      });
    },
    [fail],
  );

  // In combattimento la pedina si muove solo nel proprio turno (il server lo verifica comunque).
  const outOfTurn = useCallback(
    (tokenId: string) => {
      const c = combatState?.combat;
      if (!c || c.status !== "active") return false;
      const turn = combatState.order.find((t) => t.members.some((m) => m.token_id === tokenId));
      return !!turn && turn.key !== c.current_turn;
    },
    [combatState],
  );

  const moveTo = useCallback(
    (tokenId: string, to: Point) => {
      if (map?.movement_locked) return fail("Il DM ha bloccato i movimenti.");
      if (outOfTurn(tokenId)) return fail("Non è il tuo turno: aspetta il tuo turno per muoverti.");
      setPending({ id: tokenId, p: to });
      run(() => movePlayerToken(campaignId, tokenId, to));
    },
    [campaignId, map?.movement_locked, run, fail, outOfTurn],
  );

  const step = useCallback(
    (dx: number, dy: number) => {
      if (!shownToken || !map) return;
      if (dx === 0 && dy === 0) return canvasHandle.current?.centerOn(shownToken, 9);
      moveTo(shownToken.id, { x: shownToken.x + dx * map.grid_size, y: shownToken.y + dy * map.grid_size });
    },
    [shownToken, map, moveTo],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dir = KEY_DIRS[e.key];
      if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      step(dir[0], dir[1]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const onMapTap = (world: Point) => {
    if (!map) return;
    // Tocco su una casella: mostra la distanza. Un secondo tocco sulla stessa casella la nasconde.
    const cell = cellAt(world, map);
    setTarget((t) => (t && t.col === cell.col && t.row === cell.row ? null : cell));
  };

  const goToTarget = () => {
    if (!shownToken || !map || !target) return;
    moveTo(shownToken.id, cellCenter(target, map));
    setTarget(null);
  };

  // --- schermate speciali ----------------------------------------------------------------
  if (revoked) {
    return (
      <Centered>
        <p className="font-display text-2xl font-semibold">Accesso revocato</p>
        <p className="mt-2 text-white/60">Il DM ha scollegato il tuo personaggio.</p>
        <Link href="/play" className="mt-6 underline">
          Torna alle partite
        </Link>
      </Centered>
    );
  }

  // Durante il piazzamento di un'area la barra in fondo prende il posto di croce e misura.
  const canMove = !!(map && shownToken) && !activePlacing;
  const overlay = "bg-black/55 backdrop-blur-md ring-1 ring-white/10";

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#060504] text-white">
      {/* mappa a tutto schermo: i comandi le stanno sopra */}
      {view?.map ? (
        <LiveCanvas
          state={view}
          selectedTokenId={shownToken?.id}
          turnTokenIds={combatState?.currentTokenIds}
          measure={activePlacing ? null : measure}
          areaOverlays={areaOverlays}
          exploredReveal={0.42}
          handleRef={canvasHandle}
          onTokenTap={(id) => {
            if (activePlacing) {
              const t = view.tokens.find((x) => x.id === id);
              if (t) setPlacing({ ...activePlacing, aim: { x: t.x, y: t.y } });
              return;
            }
            if (myTokens.some((t) => t.id === id)) {
              setChosenId(id);
              setTarget(null);
            }
          }}
          onTokenDrop={activePlacing ? undefined : (id, world) => moveTo(id, world)}
          onDoorTap={(id) => run(() => togglePlayerDoor(campaignId, id))}
          onMapTap={(world) => (activePlacing ? setPlacing({ ...activePlacing, aim: world }) : onMapTap(world))}
        />
      ) : (
        <Centered>
          {data ? (
            <>
              <p className="font-display text-xl font-semibold">Nessuna mappa in gioco</p>
              <p className="mt-2 text-sm text-white/60">Quando il DM ne metterà in gioco una, comparirà qui.</p>
            </>
          ) : (
            <p className="text-white/60">Collegamento al tavolo…</p>
          )}
        </Centered>
      )}

      {/* barra superiore flottante */}
      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className={cn("pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 rounded-2xl py-1.5 pl-2 pr-3", overlay)}>
          {hasOtherCampaigns ? (
            <Link href="/play" aria-label="Le tue partite" className="rounded-lg p-1 text-white/70">
              <ChevronLeft size={18} />
            </Link>
          ) : null}
          <span
            className={cn(
              "ml-1 size-2 shrink-0 rounded-full",
              status === "open" ? "bg-emerald-400" : status === "connecting" ? "animate-pulse bg-amber-400" : "bg-red-500",
            )}
            title={status === "open" ? "Collegato" : "Connessione in corso…"}
          />
          <p className="min-w-0 truncate text-sm">
            <span className="font-semibold">{map?.name ?? "In attesa…"}</span>
            <span className="text-white/45"> · {campaignName}</span>
          </p>
        </div>
        {map ? (
          <button
            type="button"
            aria-label="Mostra tutta la mappa"
            onClick={() => canvasHandle.current?.fit()}
            className={cn("pointer-events-auto inline-flex size-11 shrink-0 items-center justify-center rounded-2xl text-white/85", overlay)}
          >
            <Expand size={18} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label="Scheda personaggio"
          className={cn("pointer-events-auto flex h-11 shrink-0 items-center gap-1.5 rounded-2xl pl-1.5 pr-2.5", overlay)}
        >
          <Avatar character={sheetCharacter} size={32} />
          {hp ? (
            <span
              className={cn(
                "font-mono text-sm font-semibold tabular-nums",
                hp.hp_current === 0 ? "text-red-400" : hp.hp_current <= hp.hp_max / 2 ? "text-amber-300" : "text-white",
              )}
            >
              {hp.hp_current}
              <span className="text-white/45">/{hp.hp_max}</span>
            </span>
          ) : null}
        </button>
      </header>

      {/* avvisi */}
      <div className="pointer-events-none absolute inset-x-0 top-[calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)] flex flex-col items-center gap-2 px-2">
        {inCombat && combatState ? (
          <PlayerCombat
            campaignId={campaignId}
            state={combatState}
            scale={map ? { distance: map.grid_distance, units: map.grid_units } : null}
            tokens={data?.tokens ?? []}
            grid={map ? { grid_size: map.grid_size, grid_distance: map.grid_distance, grid_units: map.grid_units } : null}
            notify={fail}
            onStartArea={(p) => {
              setTarget(null);
              setPlacing(p);
            }}
          />
        ) : null}
        {map?.movement_locked ? (
          <span className="flex items-center gap-1.5 rounded-full bg-amber-500/90 px-3 py-1 text-xs font-semibold text-black shadow-pop">
            <Lock size={13} /> Movimenti bloccati dal DM
          </span>
        ) : null}
        {map && !shownToken ? (
          <span className="rounded-full bg-black/70 px-3 py-1 text-xs text-white/80">
            La tua pedina non è su questa mappa
          </span>
        ) : null}
        {toast ? (
          <span
            className={cn(
              "animate-fade-up rounded-xl px-4 py-2 text-sm font-medium shadow-pop",
              toast.tone === "error" ? "bg-red-600/95" : "bg-neutral-800/95 ring-1 ring-white/15",
            )}
          >
            {toast.text}
          </span>
        ) : null}
      </div>

      {/* ordine d'iniziativa (in fondo): il pannello sale da qui */}
      {activePlacing ? (
        <div className="absolute inset-x-2 bottom-[max(0.75rem,env(safe-area-inset-bottom))]">
          <AreaPlacementBar
            campaignId={campaignId}
            placement={activePlacing}
            preview={areaPreview}
            notify={fail}
            onCancel={() => setPlacing(null)}
            onDone={() => setPlacing(null)}
          />
        </div>
      ) : inCombat && combatState ? (
        <InitiativeDock
          campaignId={campaignId}
          state={combatState}
          notify={fail}
          className="absolute inset-x-2 bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
        />
      ) : null}

      {/* misura (in basso a sinistra) */}
      {measure && measureCells !== null && map && !activePlacing ? (
        <div
          className={cn(
            "absolute left-2 w-40 rounded-2xl p-3",
            bottomOffset,
            overlay,
          )}
        >
          <div className="flex items-start gap-2">
            <Ruler size={16} className="mt-0.5 shrink-0 text-sky-400" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-xl font-semibold leading-none">{measure.label}</p>
              {measureCells > 0 ? (
                <p className="mt-1 text-xs text-white/55">
                  {measureCells} {measureCells === 1 ? "casella" : "caselle"}
                </p>
              ) : null}
            </div>
            <button type="button" aria-label="Nascondi misura" onClick={() => setTarget(null)} className="-m-1 p-1 text-white/50">
              <X size={16} />
            </button>
          </div>
          {measureCells > 0 && canMove ? (
            <button
              type="button"
              onClick={goToTarget}
              disabled={map.movement_locked}
              className="mt-2.5 w-full rounded-xl bg-sky-500 py-2 text-sm font-semibold text-black active:scale-95 disabled:opacity-40"
            >
              Vai qui
            </button>
          ) : null}
        </div>
      ) : null}

      {/* croce direzionale compatta (in basso a destra), richiudibile */}
      {canMove ? (
        <div className={cn("absolute right-2", bottomOffset)}>
          {padOpen ? (
            <div className={cn("relative grid grid-cols-3 gap-1 rounded-2xl p-1.5", overlay)}>
              {DIRS.map((d) => {
                const Icon = d.icon;
                const center = d.dx === 0 && d.dy === 0;
                return (
                  <button
                    key={d.label}
                    type="button"
                    aria-label={d.label}
                    disabled={!center && map.movement_locked}
                    onClick={() => step(d.dx, d.dy)}
                    className={cn(
                      "inline-flex size-11 touch-manipulation items-center justify-center rounded-xl transition-transform active:scale-90 disabled:opacity-30",
                      center ? "text-white/60" : "bg-white/10 text-white active:bg-accent",
                    )}
                  >
                    <Icon size={center ? 16 : 20} />
                  </button>
                );
              })}
              <button
                type="button"
                aria-label="Nascondi i comandi"
                onClick={() => setPadOpen(false)}
                className="absolute -left-2 -top-2 inline-flex size-6 items-center justify-center rounded-full bg-black/80 text-white/70 ring-1 ring-white/15"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Mostra i comandi di movimento"
              onClick={() => setPadOpen(true)}
              className={cn("inline-flex size-12 items-center justify-center rounded-2xl text-white", overlay)}
            >
              <Move size={20} />
            </button>
          )}
        </div>
      ) : null}

      {/* scheda personaggio: a tutto schermo, sempre in tema scuro */}
      {sheetOpen ? (
        <div className="theme-dark fixed inset-0 z-50 animate-fade-up bg-bg text-text">
          {sheetState?.character ? (
            <CharacterSheet
              campaignId={campaignId}
              state={sheetState}
              variant="phone"
              header={
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Torna alla mappa"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-text-muted"
                >
                  <ChevronDown size={20} />
                </button>
              }
              footer={
                <div className="mt-6 space-y-4">
                  {characters.length > 1 ? (
                    <div>
                      <h3 className="mb-2 font-display text-[15px] font-semibold">I tuoi personaggi</h3>
                      <div className="space-y-1.5">
                        {characters.map((c) => {
                          const token = myTokens.find((t) => t.name === c.name);
                          return (
                            <div key={c.id} className="flex items-center gap-3 rounded-xl bg-surface-2/60 p-2 ring-1 ring-border">
                              <Avatar character={c} size={36} />
                              <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                              {c.id !== sheetCharacter?.id ? (
                                <button type="button" onClick={() => setSheetCharId(c.id)} className="rounded-lg bg-surface-3 px-3 py-1.5 text-sm">
                                  Scheda
                                </button>
                              ) : null}
                              {token ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setChosenId(token.id);
                                    setSheetCharId(c.id);
                                    setSheetOpen(false);
                                    canvasHandle.current?.centerOn(token, 9);
                                  }}
                                  className="rounded-lg bg-surface-3 px-3 py-1.5 text-sm"
                                >
                                  Controlla
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                  <ul className="space-y-1.5 rounded-xl bg-surface-2/60 p-3 text-sm text-text-muted">
                    <li>Tocca un&apos;abilità, un tiro salvezza o un attacco per tirare (o per inserire il dado fisico).</li>
                    <li>Sulla mappa: tocca una casella per misurare, poi &quot;Vai qui&quot;. Puoi anche trascinare la pedina.</li>
                    <li>Tocca una porta vicina per aprirla o chiuderla. Due dita per zoomare.</li>
                  </ul>
                  <div className="flex items-center justify-between border-t border-border pt-4 text-sm text-text-muted">
                    <span className="truncate">Accesso come {username}</span>
                    <form action={signOut}>
                      <button type="submit" className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-text">
                        <LogOut size={15} /> Esci
                      </button>
                    </form>
                  </div>
                </div>
              }
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
              <p className="text-text-muted">Caricamento della scheda…</p>
              <button type="button" onClick={() => setSheetOpen(false)} className="rounded-xl bg-surface-2 px-4 py-2 text-sm">
                Torna alla mappa
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-dvh flex-col items-center justify-center p-6 text-center text-white">{children}</div>;
}

function Avatar({ character, size }: { character?: PlayerCharacter; size: number }) {
  if (character?.image_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={character.image_url}
        alt=""
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full object-cover ring-2 ring-white/20"
      />
    );
  }
  return (
    <span
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-on-accent"
    >
      {(character?.name ?? "?").slice(0, 2).toUpperCase()}
    </span>
  );
}
