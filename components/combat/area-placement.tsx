"use client";

import { useMemo, useState } from "react";
import { Check, Flame, X } from "lucide-react";
import type { MyAreaOption, MyCombatant } from "@/lib/combat/types";
import type { PublicToken } from "@/lib/live/state";
import type { Point } from "@/lib/maps/geometry";
import {
  AREA_SHAPE_LABEL,
  affectedTokens,
  areaCells,
  distanceToPointCells,
  fromCaster,
  isDirectional,
  placeArea,
  type AreaGeometry,
  type AreaGrid,
  type Cell,
} from "@/lib/combat/area";
import { cellMetres } from "@/lib/combat/attack";
import { formatDistance } from "@/lib/maps/scale";
import { cn } from "@/lib/utils";
import { castArea } from "@/app/play/combat-actions";
import type { AttackGrid } from "./player-attack";

/** Area scelta dal giocatore, in attesa di essere piazzata sulla mappa. */
export interface AreaPlacement {
  me: MyCombatant;
  option: MyAreaOption;
  slotLevel: number | null;
  /** Dadi fisici: somma dei dadi di danno. */
  damageDice: number | null;
  damageFormula: string;
  aim: Point | null;
}

export interface AreaPreview {
  geometry: AreaGeometry;
  cells: Cell[];
  targets: PublicToken[];
  outOfRange: number | null;
}

/** Anteprima calcolata sul telefono (senza muri: quelli li conosce solo il server). */
export type PlacementGrid = AttackGrid & AreaGrid;

export function useAreaPreview(placement: AreaPlacement | null, tokens: PublicToken[], grid: PlacementGrid | null): AreaPreview | null {
  return useMemo(() => {
    if (!placement || !grid) return null;
    const caster = tokens.find((t) => t.id === placement.me.token_id) ?? null;
    if (!caster) return null;
    const directional = isDirectional(placement.option);
    const aim = placement.aim ?? (fromCaster(placement.option) && !directional ? { x: caster.x, y: caster.y } : null);
    if (!aim) return null;
    const mpc = cellMetres({ distance: grid.grid_distance, units: grid.grid_units });
    const geometry = placeArea(placement.option, caster, aim, grid, mpc);
    const cells = areaCells(geometry, grid);
    const targets = affectedTokens(cells, tokens, grid).filter((t) => !(geometry.shape === "emanation" && t.id === caster.id));
    let outOfRange: number | null = null;
    if (!fromCaster(placement.option)) {
      const m = distanceToPointCells(caster, geometry.origin, grid.grid_size) * mpc;
      if (m > placement.option.range + 1e-6) outOfRange = m;
    }
    return { geometry, cells, targets, outOfRange };
  }, [placement, tokens, grid]);
}

/** Barra in fondo durante il piazzamento: istruzioni, bersagli stimati, Annulla / Lancia. */
export function AreaPlacementBar({
  campaignId,
  placement,
  preview,
  notify,
  onCancel,
  onDone,
}: {
  campaignId: string;
  placement: AreaPlacement;
  preview: AreaPreview | null;
  notify: (message: string, tone?: "error" | "info") => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Creature nell'area da risparmiare (es. alleati): di default si colpiscono tutte.
  const [spared, setSpared] = useState<Set<string>>(() => new Set());
  const o = placement.option;
  const targets = preview?.targets ?? [];
  const chosen = targets.filter((t) => !spared.has(t.id)).length;
  const toggle = (id: string) =>
    setSpared((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const directional = isDirectional(o);
  const hint = directional
    ? "Tocca la mappa nella direzione in cui vuoi l'area."
    : fromCaster(o)
      ? "L'area parte da te."
      : `Tocca il punto d'origine (gittata ${formatDistance(o.range, "m")}).`;
  const ready = !!preview && preview.outOfRange == null;

  async function launch() {
    if (!preview || !ready || busy) return;
    setBusy(true);
    try {
      const res = await castArea(campaignId, placement.me.id, {
        source: o.source,
        id: o.id,
        slotLevel: placement.slotLevel,
        aim: placement.aim ?? { x: preview.geometry.origin.x, y: preview.geometry.origin.y },
        damageDice: placement.damageDice,
        exclude: targets.filter((t) => spared.has(t.id)).map((t) => t.id),
      });
      if (!res.ok) notify(res.error);
      else {
        notify(`${o.name}: il DM sta decidendo…`, "info");
        onDone();
      }
    } catch {
      notify("Connessione persa: riprova.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pointer-events-auto rounded-2xl bg-neutral-950/90 p-2.5 text-white ring-2 ring-red-400/80 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <Flame size={16} className="shrink-0 text-red-400" />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">
          {o.name}
          <span className="font-normal text-white/60">
            {" "}
            · {AREA_SHAPE_LABEL[o.shape]} {formatDistance(o.size, "m")}
            {placement.slotLevel ? ` · slot ${placement.slotLevel}°` : ""}
          </span>
        </p>
        <button type="button" aria-label="Annulla" onClick={onCancel} className="inline-flex size-8 items-center justify-center rounded-lg bg-white/10">
          <X size={16} />
        </button>
      </div>
      <p className={cn("mt-1 text-xs", preview?.outOfRange != null ? "text-amber-300" : "text-white/60")}>
        {preview?.outOfRange != null
          ? `Troppo lontano: ${formatDistance(preview.outOfRange, "m")} su ${formatDistance(o.range, "m")}.`
          : preview
            ? targets.length
              ? `Bersagli: ${chosen} su ${targets.length}. Tocca chi vuoi risparmiare (stima: i muri li calcola il server).`
              : "Nessuna creatura nell'area (stima: i muri li calcola il server)."
            : hint}
      </p>
      {preview?.outOfRange == null && targets.length ? (
        <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
          {targets.map((t) => {
            const off = spared.has(t.id);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={!off}
                onClick={() => toggle(t.id)}
                className={cn(
                  "inline-flex h-8 max-w-[11rem] items-center gap-1 rounded-lg px-2 text-xs font-semibold",
                  off ? "bg-white/5 text-white/40 line-through" : t.party ? "bg-sky-500/25 text-sky-100" : "bg-red-500/25 text-red-100",
                )}
              >
                {off ? <X size={12} className="shrink-0" /> : <Check size={12} className="shrink-0" />}
                <span className="truncate">{t.mine ? `${t.name} (tu)` : t.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <button
        type="button"
        disabled={!ready || busy}
        onClick={() => void launch()}
        className="mt-2 h-11 w-full rounded-xl bg-red-500 text-base font-bold active:scale-[0.98] disabled:opacity-40"
      >
        {preview ? `Lancia ${o.name}` : hint}
      </button>
    </div>
  );
}
