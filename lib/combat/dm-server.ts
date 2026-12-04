// Parti comuni alle azioni del DM sul combattimento (tracker e azioni dei mostri):
// permessi, gestione degli errori, PF e slot. Non è un modulo "use server":
// lo importano i file di azioni.

import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { isCampaignOwner } from "@/lib/live/access";
import { DiceError } from "@/lib/dice";
import { applyDamage, applyHealing } from "@/lib/rules/dnd5e";
import { mutateCharacter } from "@/lib/sheets/server";
import { mutateTokenHp } from "@/lib/monsters/server";
import { CombatError } from "./server";
import type { CombatResult, DmCombatant } from "./types";

export const uuid = z.uuid();

export class Forbidden extends Error {}

/** L'utente è il DM (proprietario) della campagna. */
export async function dm(campaignId: string) {
  uuid.parse(campaignId);
  const user = await getCurrentUser();
  if (!user) throw new Forbidden("Non autenticato.");
  if (!(await isCampaignOwner(user.id, campaignId))) throw new Forbidden("Non consentito.");
  return user;
}

export async function guard<T>(task: () => Promise<T>): Promise<CombatResult<T>> {
  try {
    return { ok: true, data: await task() };
  } catch (err) {
    if (err instanceof Forbidden || err instanceof CombatError || err instanceof DiceError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof z.ZodError) return { ok: false, error: "Dati non validi." };
    console.error("[combat] errore", err);
    return { ok: false, error: "Errore del server: riprova." };
  }
}

/** Danni o cure a un partecipante: sulla scheda (PG) o sul token (mostri, NPC). false = niente PF. */
export async function changeHp(campaignId: string, userId: string, c: DmCombatant, kind: "damage" | "heal", amount: number) {
  if (c.character_id) {
    await mutateCharacter(c.character_id, userId, (cur) => {
      const before = { current: cur.hp_current, max: cur.hp_max, temp: cur.hp_temp, deathSaves: cur.death_saves };
      const after = kind === "damage" ? applyDamage(before, amount).state : applyHealing(before, amount).state;
      return {
        cols: { hp_current: after.current, hp_temp: after.temp, death_saves: after.deathSaves },
        log: {
          kind,
          diff: { amount, hp: { from: before.current, to: after.current }, temp: { from: before.temp, to: after.temp } },
        },
      };
    });
    return true;
  }
  if (c.token_id && c.hp) {
    await mutateTokenHp(campaignId, c.token_id, { kind, amount });
    return true;
  }
  return false;
}

export async function refundSlot(characterId: string, userId: string, kind: "slot" | "pact", level: number, name: string) {
  await mutateCharacter(characterId, userId, (cur) => {
    const sheet = structuredClone(cur.sheet);
    if (kind === "pact") sheet.spellcasting.pactUsed = Math.max(0, sheet.spellcasting.pactUsed - 1);
    else sheet.spellcasting.slotsUsed[level - 1] = Math.max(0, (sheet.spellcasting.slotsUsed[level - 1] ?? 0) - 1);
    return { sheet, log: { kind: "slot", diff: { [`slot ${level}`]: { from: name, to: "restituito" } } } };
  });
}
