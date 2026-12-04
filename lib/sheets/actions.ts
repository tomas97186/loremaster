"use server";

// Azioni sulla scheda, usate sia dal telefono del giocatore sia dal DM.
// Ogni azione verifica chi la chiama: il DM della campagna o il giocatore
// collegato a quel personaggio. Nessun altro (403).

import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { characterAccess, isCampaignOwner, playerCharacterIds } from "@/lib/live/access";
import { newId } from "@/lib/maps/id";
import { DiceError, manualRoll, roll, type RollResult } from "@/lib/dice";
import { cryptoRng } from "@/lib/dice/server";
import {
  CONDITION_KEYS,
  PatchError,
  SheetOpSchema,
  applyDamage,
  applyDeathSave,
  applyHealing,
  applySheetOps,
  applyTempHp,
  computeSheet,
  hitDieHealing,
  longRest,
  shortRest,
  type DeathSaveOutcome,
  type Sheet,
  type SheetOp,
} from "@/lib/rules/dnd5e";
import { mutateCharacter, saveRoll } from "./server";
import type { ActionResult, CombatCols, RollEntry } from "./types";

const uuid = z.uuid();

class Forbidden extends Error {}

async function access(characterId: string) {
  uuid.parse(characterId);
  const user = await getCurrentUser();
  if (!user) throw new Forbidden("Non autenticato.");
  const acc = await characterAccess(user.id, characterId);
  if (!acc) throw new Forbidden("Non puoi modificare questa scheda.");
  return { user, ...acc };
}

/** Converte gli errori "attesi" in messaggi per l'utente, senza esporre il resto. */
async function guard<T>(task: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await task() };
  } catch (err) {
    if (err instanceof Forbidden || err instanceof PatchError || err instanceof DiceError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof z.ZodError) return { ok: false, error: "Dati non validi." };
    if (err instanceof Error && err.message.startsWith("Serve almeno")) return { ok: false, error: err.message };
    console.error("[sheet] errore", err);
    return { ok: false, error: "Errore del server: riprova." };
  }
}

// ---------------------------------------------------------------------------
// scheda (documento JSON)
// ---------------------------------------------------------------------------

function readPath(sheet: Sheet, path: (string | number)[]): unknown {
  let cur: unknown = sheet;
  for (const k of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = Array.isArray(cur)
      ? typeof k === "number"
        ? cur[k]
        : cur.find((v) => (v as { id?: unknown })?.id === k)
      : (cur as Record<string, unknown>)[String(k)];
  }
  return cur;
}

/** Etichetta leggibile di un percorso: gli id delle voci diventano il loro nome. */
function pathLabel(sheet: Sheet, path: (string | number)[]): string {
  const parts: string[] = [];
  let cur: unknown = sheet;
  for (const k of path) {
    if (Array.isArray(cur) && typeof k === "string") {
      const item = cur.find((v) => (v as { id?: unknown })?.id === k) as { name?: string } | undefined;
      parts.push(`[${item?.name || "?"}]`);
      cur = item;
    } else {
      parts.push(String(k));
      cur = cur && typeof cur === "object" ? (cur as Record<string, unknown>)[String(k)] : undefined;
    }
  }
  return parts.join(".").replace(/\.\[/g, "[");
}

export async function updateSheet(characterId: string, rawOps: SheetOp[]): Promise<ActionResult> {
  return guard(async () => {
    const ops = z.array(SheetOpSchema).min(1).max(50).parse(rawOps);
    const { user } = await access(characterId);
    await mutateCharacter(characterId, user.id, (cur) => {
      const sheet = applySheetOps(cur.sheet, ops, newId);
      const diff: Record<string, unknown> = {};
      for (const op of ops) {
        if (op.op === "set" || op.op === "unset") {
          diff[pathLabel(cur.sheet, op.path)] = { from: readPath(cur.sheet, op.path), to: readPath(sheet, op.path) };
        } else if (op.op === "add") {
          diff[`+${op.list}`] = { from: null, to: String(op.value.name ?? "") };
        } else {
          const item = readPath(cur.sheet, [...op.list.split("."), op.id]) as { name?: string } | undefined;
          diff[`-${op.list}`] = { from: item?.name ?? "", to: null };
        }
      }
      return { sheet, log: { kind: "sheet", diff } };
    });
    return undefined;
  });
}

// ---------------------------------------------------------------------------
// colonne di combattimento
// ---------------------------------------------------------------------------

const CombatPatchSchema = z
  .object({
    hp_current: z.number().int().min(0).max(9999),
    hp_max: z.number().int().min(0).max(9999),
    hp_temp: z.number().int().min(0).max(9999),
    armor_class: z.number().int().min(0).max(99),
    speed: z.number().int().min(0).max(200),
    conditions: z.array(z.enum(CONDITION_KEYS)).max(CONDITION_KEYS.length),
    exhaustion: z.number().int().min(0).max(6),
    heroic_inspiration: z.boolean(),
    death_saves: z.object({ successes: z.number().int().min(0).max(3), failures: z.number().int().min(0).max(3) }),
  })
  .partial();

export async function updateCombatStats(
  characterId: string,
  patch: Partial<Omit<CombatCols, "initiative_bonus">>,
): Promise<ActionResult> {
  return guard(async () => {
    const values = CombatPatchSchema.parse(patch);
    const { user } = await access(characterId);
    await mutateCharacter(characterId, user.id, (cur) => {
      const diff: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(values)) {
        diff[k] = { from: cur[k as keyof CombatCols], to: v };
      }
      // Le condizioni senza duplicati.
      const cols = values.conditions ? { ...values, conditions: [...new Set(values.conditions)] } : values;
      return { cols, log: { kind: "stats", diff } };
    });
    return undefined;
  });
}

export async function changeHp(
  characterId: string,
  input: { kind: "damage" | "heal" | "temp"; amount: number; critical?: boolean },
): Promise<ActionResult<{ dead: boolean; droppedToZero: boolean }>> {
  return guard(async () => {
    const { kind, amount, critical } = z
      .object({
        kind: z.enum(["damage", "heal", "temp"]),
        amount: z.number().int().min(0).max(9999),
        critical: z.boolean().optional(),
      })
      .parse(input);
    const { user } = await access(characterId);
    const { result } = await mutateCharacter(characterId, user.id, (cur) => {
      const before = { current: cur.hp_current, max: cur.hp_max, temp: cur.hp_temp, deathSaves: cur.death_saves };
      let after = before;
      let flags = { dead: false, droppedToZero: false };
      if (kind === "damage") {
        const r = applyDamage(before, amount, { critical });
        after = r.state;
        flags = { dead: r.dead, droppedToZero: r.droppedToZero };
      } else if (kind === "heal") {
        after = applyHealing(before, amount).state;
      } else {
        after = applyTempHp(before, amount);
      }
      return {
        cols: { hp_current: after.current, hp_temp: after.temp, death_saves: after.deathSaves },
        log: {
          kind,
          diff: {
            amount,
            hp: { from: before.current, to: after.current },
            temp: { from: before.temp, to: after.temp },
          },
        },
        result: flags,
      };
    });
    return result!;
  });
}

// ---------------------------------------------------------------------------
// riposi, dadi vita, tiri contro la morte
// ---------------------------------------------------------------------------

export async function takeRest(characterId: string, kind: "short" | "long"): Promise<ActionResult> {
  return guard(async () => {
    z.enum(["short", "long"]).parse(kind);
    const { user } = await access(characterId);
    await mutateCharacter(characterId, user.id, (cur) => {
      const target = {
        sheet: cur.sheet,
        hp: { current: cur.hp_current, max: cur.hp_max, temp: cur.hp_temp, deathSaves: cur.death_saves },
        exhaustion: cur.exhaustion,
      };
      const next = kind === "short" ? shortRest(target) : longRest(target);
      return {
        sheet: next.sheet,
        cols: {
          hp_current: next.hp.current,
          hp_temp: next.hp.temp,
          death_saves: next.hp.deathSaves,
          exhaustion: next.exhaustion,
        },
        log: {
          kind: kind === "short" ? "short_rest" : "long_rest",
          diff: {
            hp: { from: cur.hp_current, to: next.hp.current },
            exhaustion: { from: cur.exhaustion, to: next.exhaustion },
          },
        },
      };
    });
    return undefined;
  });
}

function rollOrManual(formula: string, manual: number | null | undefined): RollResult {
  return manual == null ? roll(formula, cryptoRng) : manualRoll(formula, manual);
}

const manualSchema = z.number().int().min(-999).max(9999).nullable().optional();

export async function spendHitDie(
  characterId: string,
  classId: string,
  manual?: number | null,
): Promise<ActionResult<{ roll: RollEntry; healed: number }>> {
  return guard(async () => {
    z.string().min(1).max(64).parse(classId);
    manualSchema.parse(manual);
    const { user, campaignId } = await access(characterId);
    let rolled: RollResult | null = null;
    const { result } = await mutateCharacter(characterId, user.id, (cur) => {
      const cls = cur.sheet.classes.find((c) => c.id === classId);
      if (!cls) throw new PatchError("Classe non trovata.");
      if (cls.hitDiceUsed >= cls.level) throw new PatchError("Nessun dado vita rimasto per questa classe.");
      const con = computeSheet(cur.sheet, cur).modifiers.con;
      rolled = rollOrManual(`1d${cls.hitDie}`, manual);
      const healed = hitDieHealing(rolled.total, con);
      const hp = applyHealing(
        { current: cur.hp_current, max: cur.hp_max, temp: cur.hp_temp, deathSaves: cur.death_saves },
        healed,
      ).state;
      return {
        sheet: {
          ...cur.sheet,
          classes: cur.sheet.classes.map((c) => (c.id === classId ? { ...c, hitDiceUsed: c.hitDiceUsed + 1 } : c)),
        },
        cols: { hp_current: hp.current, death_saves: hp.deathSaves },
        log: { kind: "hit_die", diff: { die: `d${cls.hitDie}`, roll: rolled.total, hp: { from: cur.hp_current, to: hp.current } } },
        result: hp.current - cur.hp_current,
      };
    });
    const entry = await saveRoll({
      campaignId,
      userId: user.id,
      characterId,
      result: rolled!,
      reason: "Dado vita",
      visibility: "public",
    });
    return { roll: entry, healed: result ?? 0 };
  });
}

export async function rollDeathSave(
  characterId: string,
  manual?: number | null,
): Promise<ActionResult<{ roll: RollEntry; outcome: DeathSaveOutcome }>> {
  return guard(async () => {
    manualSchema.parse(manual);
    const { user, campaignId } = await access(characterId);
    let rolled: RollResult | null = null;
    const { result } = await mutateCharacter(characterId, user.id, (cur) => {
      if (cur.hp_current > 0) throw new PatchError("Il personaggio non è a 0 PF.");
      // Il tiro contro la morte è un tiro salvezza: l'indebolimento si applica.
      const penalty = computeSheet(cur.sheet, cur).d20Penalty;
      rolled = rollOrManual(penalty ? `1d20-${penalty}` : "1d20", manual);
      // 1 e 20 contano sul dado naturale, la soglia di 10 sul totale.
      const r = applyDeathSave(
        { current: cur.hp_current, max: cur.hp_max, temp: cur.hp_temp, deathSaves: cur.death_saves },
        rolled.total,
        rolled.natural ?? rolled.total,
      );
      return {
        cols: { hp_current: r.state.current, death_saves: r.state.deathSaves },
        log: { kind: "death_save", diff: { roll: rolled.total, outcome: r.outcome } },
        result: r.outcome,
      };
    });
    const entry = await saveRoll({
      campaignId,
      userId: user.id,
      characterId,
      result: rolled!,
      reason: "Tiro contro la morte",
      visibility: "public",
    });
    return { roll: entry, outcome: result! };
  });
}

// ---------------------------------------------------------------------------
// tiri di dado
// ---------------------------------------------------------------------------

const RollInputSchema = z.object({
  characterId: z.uuid().nullable(),
  formula: z.string().min(1).max(120),
  reason: z.string().max(120).nullable().optional(),
  visibility: z.enum(["public", "dm"]).default("public"),
  manual: manualSchema,
});

/**
 * Tira (o registra un tiro fatto con i dadi fisici). I giocatori tirano solo
 * per i propri personaggi e sempre in pubblico; il DM può tirare in segreto.
 */
export async function rollDice(
  campaignId: string,
  input: z.input<typeof RollInputSchema>,
): Promise<ActionResult<RollEntry>> {
  return guard(async () => {
    uuid.parse(campaignId);
    const data = RollInputSchema.parse(input);
    const user = await getCurrentUser();
    if (!user) throw new Forbidden("Non autenticato.");

    const isDm = await isCampaignOwner(user.id, campaignId);
    if (!isDm) {
      const mine = await playerCharacterIds(user.id, campaignId);
      if (mine.length === 0) throw new Forbidden("Non partecipi a questa campagna.");
      if (data.characterId && !mine.includes(data.characterId)) throw new Forbidden("Puoi tirare solo per il tuo personaggio.");
      if (data.visibility === "dm") throw new Forbidden("Solo il DM può tirare in segreto.");
    } else if (data.characterId) {
      const acc = await characterAccess(user.id, data.characterId);
      if (!acc || acc.campaignId !== campaignId) throw new Forbidden("Personaggio non trovato.");
    }

    const result = rollOrManual(data.formula, data.manual);
    return saveRoll({
      campaignId,
      userId: user.id,
      characterId: data.characterId,
      result,
      reason: data.reason?.trim() || null,
      visibility: data.visibility,
    });
  });
}
