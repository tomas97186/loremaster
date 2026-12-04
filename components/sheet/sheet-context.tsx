"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { computeSheet, type ComputedSheet, type SheetOp } from "@/lib/rules/dnd5e";
import type { CombatCols, SheetCharacter, SheetLiveState } from "@/lib/sheets/types";
import {
  changeHp,
  rollDeathSave,
  spendHitDie,
  takeRest,
  updateCombatStats,
  updateSheet,
} from "@/lib/sheets/actions";
import { formatDistance } from "@/lib/maps/scale";
import { RollDialog, RollResultCard, type RollRequest } from "./roll-dialog";
import type { RollEntry } from "@/lib/sheets/types";

export type SheetVariant = "phone" | "desktop";

interface SheetContextValue {
  campaignId: string;
  state: SheetLiveState;
  ch: SheetCharacter;
  comp: ComputedSheet;
  role: "dm" | "player";
  variant: SheetVariant;
  editing: boolean;
  setEditing: (v: boolean) => void;
  ops: (ops: SheetOp[]) => Promise<boolean>;
  stats: (patch: Partial<Omit<CombatCols, "initiative_bonus">>) => Promise<boolean>;
  hp: (kind: "damage" | "heal" | "temp", amount: number) => Promise<void>;
  rest: (kind: "short" | "long") => Promise<void>;
  hitDie: (classId: string, manual?: number | null) => Promise<void>;
  deathSave: (manual?: number | null) => Promise<void>;
  requestRoll: (req: RollRequest) => void;
  showRoll: (entry: RollEntry) => void;
  notify: (message: string, tone?: "error" | "info") => void;
  /** Caselle → distanza nella scala della campagna (es. "9 m"). */
  distance: (cells: number) => string;
}

const SheetContext = createContext<SheetContextValue | null>(null);

export function useSheet() {
  const ctx = useContext(SheetContext);
  if (!ctx) throw new Error("useSheet fuori da SheetProvider");
  return ctx;
}

export function SheetProvider({
  campaignId,
  state,
  character,
  variant,
  children,
}: {
  campaignId: string;
  state: SheetLiveState;
  character: SheetCharacter;
  variant: SheetVariant;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "error" | "info" } | null>(null);
  const [rollReq, setRollReq] = useState<RollRequest | null>(null);
  const [result, setResult] = useState<RollEntry | null>(null);
  const role = state.role === "dm" ? "dm" : "player";

  const comp = useMemo(() => computeSheet(character.sheet, character), [character]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = useCallback((message: string, tone: "error" | "info" = "error") => {
    setToast({ message, tone });
    if (tone === "error") navigator.vibrate?.(80);
  }, []);

  const handle = useCallback(
    async <T,>(p: Promise<{ ok: true; data?: T } | { ok: false; error: string }>) => {
      try {
        const r = await p;
        if (!r.ok) {
          notify(r.error);
          return null;
        }
        return { data: r.data };
      } catch {
        notify("Connessione persa: riprova.");
        return null;
      }
    },
    [notify],
  );

  const showRoll = useCallback((entry: RollEntry) => {
    setResult(entry);
    navigator.vibrate?.(entry.detail.critical ? [60, 40, 120] : 40);
  }, []);

  const value: SheetContextValue = {
    campaignId,
    state,
    ch: character,
    comp,
    role,
    variant,
    editing,
    setEditing,
    ops: async (o) => !!(await handle(updateSheet(character.id, o))),
    stats: async (patch) => !!(await handle(updateCombatStats(character.id, patch))),
    hp: async (kind, amount) => {
      const r = await handle(changeHp(character.id, { kind, amount }));
      if (r?.data?.dead) notify(`${character.name} è morto.`, "info");
      else if (r?.data?.droppedToZero) notify(`${character.name} è a terra!`, "info");
    },
    rest: async (kind) => {
      const r = await handle(takeRest(character.id, kind));
      if (r) notify(kind === "short" ? "Riposo breve completato." : "Riposo lungo completato.", "info");
    },
    hitDie: async (classId, manual) => {
      const r = await handle(spendHitDie(character.id, classId, manual));
      if (r?.data) showRoll({ ...r.data.roll, reason: `Dado vita: +${r.data.healed} PF` });
    },
    deathSave: async (manual) => {
      const r = await handle(rollDeathSave(character.id, manual));
      if (r?.data) {
        const labels = {
          success: "Successo",
          failure: "Fallimento",
          stable: "Stabile!",
          dead: "Morto",
          revived: "Si rialza con 1 PF!",
        } as const;
        showRoll({ ...r.data.roll, reason: `Contro la morte: ${labels[r.data.outcome]}` });
      }
    },
    requestRoll: setRollReq,
    showRoll,
    notify,
    distance: (cells) => formatDistance(cells * state.scale.grid_distance, state.scale.grid_units),
  };

  return (
    <SheetContext.Provider value={value}>
      {children}
      {rollReq ? (
        <RollDialog
          request={rollReq}
          onClose={() => setRollReq(null)}
          onRolled={(entry) => {
            setRollReq(null);
            showRoll(entry);
          }}
        />
      ) : null}
      {result ? <RollResultCard entry={result} onClose={() => setResult(null)} /> : null}
      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[80] flex justify-center px-4">
          <span
            className={
              toast.tone === "error"
                ? "animate-fade-up rounded-xl bg-danger px-4 py-2 text-sm font-medium text-white shadow-pop"
                : "animate-fade-up rounded-xl bg-surface-3 px-4 py-2 text-sm font-medium text-text shadow-pop ring-1 ring-border"
            }
          >
            {toast.message}
          </span>
        </div>
      ) : null}
    </SheetContext.Provider>
  );
}
