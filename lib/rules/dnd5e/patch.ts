// Modifiche puntuali alla scheda. Giocatore e DM possono modificare insieme:
// ogni modifica tocca solo il campo interessato, così due modifiche a campi
// diversi non si sovrascrivono. Le voci delle liste si indicano per id.

import { z } from "zod";
import { LIST_SCHEMAS, SheetSchema, type Sheet, type SheetList } from "./sheet";

const segment = z.union([z.string().min(1).max(64), z.number().int().min(0).max(999)]);
const FORBIDDEN = new Set(["__proto__", "prototype", "constructor"]);

export const SheetOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), path: z.array(segment).min(1).max(6), value: z.unknown() }),
  /** Toglie una chiave (es. un valore sovrascritto a mano che torna automatico). */
  z.object({ op: z.literal("unset"), path: z.array(segment).min(1).max(6) }),
  z.object({ op: z.literal("add"), list: z.enum(Object.keys(LIST_SCHEMAS) as [SheetList, ...SheetList[]]), value: z.record(z.string(), z.unknown()) }),
  z.object({ op: z.literal("remove"), list: z.enum(Object.keys(LIST_SCHEMAS) as [SheetList, ...SheetList[]]), id: z.string().min(1).max(64) }),
]);
export type SheetOp = z.infer<typeof SheetOpSchema>;

export class PatchError extends Error {}

type Container = Record<string, unknown> | unknown[];

function child(container: Container, key: string | number): unknown {
  if (Array.isArray(container)) {
    if (typeof key === "number") return container[key];
    return container.find((v) => v && typeof v === "object" && (v as { id?: unknown }).id === key);
  }
  return container[String(key)];
}

function listOf(sheet: Record<string, unknown>, list: SheetList): unknown[] {
  const parts = list.split(".");
  let cur: unknown = sheet;
  for (const p of parts) cur = (cur as Record<string, unknown>)[p];
  if (!Array.isArray(cur)) throw new PatchError(`Lista non trovata: ${list}`);
  return cur;
}

/**
 * Applica le operazioni a una copia della scheda e la rivalida per intero.
 * Lancia PatchError se un percorso non esiste o il risultato non è valido.
 */
export function applySheetOps(sheet: Sheet, ops: SheetOp[], newId: () => string): Sheet {
  const draft = structuredClone(sheet) as unknown as Record<string, unknown>;

  for (const op of ops) {
    if (op.op === "set" || op.op === "unset") {
      if (op.path.some((p) => typeof p === "string" && FORBIDDEN.has(p))) throw new PatchError("Percorso non valido.");
      let cur: unknown = draft;
      for (const key of op.path.slice(0, -1)) {
        const next = child(cur as Container, key);
        if (!next || typeof next !== "object") throw new PatchError(`Percorso non trovato: ${op.path.join(".")}`);
        cur = next;
      }
      const last = op.path[op.path.length - 1];
      if (Array.isArray(cur)) {
        if (op.op === "unset" || typeof last !== "number" || last >= cur.length) throw new PatchError("Indice non valido.");
        cur[last] = op.value;
      } else if (op.op === "unset") {
        delete (cur as Record<string, unknown>)[String(last)];
      } else {
        (cur as Record<string, unknown>)[String(last)] = op.value;
      }
    } else if (op.op === "add") {
      const list = listOf(draft, op.list);
      const item = LIST_SCHEMAS[op.list].safeParse({ ...op.value, id: newId() });
      if (!item.success) throw new PatchError("Voce non valida.");
      list.push(item.data);
    } else {
      const list = listOf(draft, op.list);
      const idx = list.findIndex((v) => (v as { id?: unknown })?.id === op.id);
      if (idx >= 0) list.splice(idx, 1);
    }
  }

  const parsed = SheetSchema.safeParse(draft);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PatchError(`Valore non valido (${issue?.path.join(".") || "scheda"}): ${issue?.message ?? ""}`);
  }
  return parsed.data;
}
