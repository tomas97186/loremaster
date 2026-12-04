"use server";

// Lettura del compendio incantesimi per la scheda: la usano sia il DM sia i
// giocatori della campagna (che non sono proprietari, quindi niente QueryBuilder).

import { z } from "zod";
import { getCurrentUser } from "@/lib/db/auth";
import { isCampaignOwner, playerCharacterIds } from "@/lib/live/access";
import type { CompendiumSpell, SpellIndexEntry } from "./catalog";
import { campaignSpellIndex, spellByRef, srdSpellIndex } from "./server";

async function canRead(campaignId: string) {
  z.uuid().parse(campaignId);
  const user = await getCurrentUser();
  if (!user) return false;
  if (await isCampaignOwner(user.id, campaignId)) return true;
  return (await playerCharacterIds(user.id, campaignId)).length > 0;
}

/** Tutto l'elenco (SRD + campagna), senza descrizioni: si filtra nel browser. */
export async function spellCatalog(campaignId: string): Promise<SpellIndexEntry[] | null> {
  if (!(await canRead(campaignId))) return null;
  const [camp, srd] = await Promise.all([campaignSpellIndex(campaignId), srdSpellIndex()]);
  return [...camp, ...srd];
}

/** Voce completa, con descrizione e livelli superiori. */
export async function spellDetail(campaignId: string, ref: string): Promise<CompendiumSpell | null> {
  if (typeof ref !== "string" || ref.length > 80) return null;
  if (!(await canRead(campaignId))) return null;
  return spellByRef(campaignId, ref);
}
