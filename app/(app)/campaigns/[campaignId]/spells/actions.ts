"use server";

// Libreria incantesimi della campagna (homebrew), gestita dal DM.
// Le voci SRD restano nel file in bundle; qui se ne può fare una copia modificabile.

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/client";
import { CompendiumSpellSchema, type CompendiumSpell } from "@/lib/spells/catalog";
import { spellByRef } from "@/lib/spells/server";

const uuid = z.uuid();

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

const libraryPath = (campaignId: string) => `/campaigns/${campaignId}/spells`;

function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof z.ZodError) return { ok: false, error: "Dati non validi: controlla i campi." };
  console.error("[spells] errore", err);
  return { ok: false, error: "Salvataggio non riuscito: riprova." };
}

async function insert(campaignId: string, spell: CompendiumSpell) {
  const db = await createClient();
  const { data, error } = await db
    .from("campaign_spells")
    .insert({ campaign_id: campaignId, name: spell.name, level: spell.level, data: JSON.stringify(spell) })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) throw new Error(error?.message ?? "Creazione non riuscita.");
  return data.id;
}

/** Nuovo incantesimo homebrew (vuoto) o copia modificabile di una voce SRD. */
export async function createCampaignSpell(campaignId: string, fromRef?: string): Promise<Result<{ id: string; spell: CompendiumSpell }>> {
  try {
    uuid.parse(campaignId);
    let spell: CompendiumSpell;
    if (fromRef) {
      const src = await spellByRef(campaignId, z.string().max(80).parse(fromRef));
      if (!src) return { ok: false, error: "Voce non trovata." };
      spell = { ...src };
    } else {
      spell = CompendiumSpellSchema.parse({ name: "Nuovo incantesimo", castingText: "1 azione" });
    }
    const id = await insert(campaignId, spell);
    revalidatePath(libraryPath(campaignId));
    return { ok: true, data: { id, spell } };
  } catch (err) {
    return fail(err);
  }
}

export async function saveCampaignSpell(campaignId: string, spellId: string, input: unknown): Promise<Result> {
  try {
    uuid.parse(campaignId);
    uuid.parse(spellId);
    const spell = CompendiumSpellSchema.parse(input);
    const db = await createClient();
    const { error } = await db
      .from("campaign_spells")
      .update({ name: spell.name, level: spell.level, data: JSON.stringify(spell) })
      .eq("id", spellId)
      .eq("campaign_id", campaignId);
    if (error) throw new Error(error.message);
    revalidatePath(libraryPath(campaignId));
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteCampaignSpell(campaignId: string, spellId: string): Promise<Result> {
  try {
    uuid.parse(campaignId);
    uuid.parse(spellId);
    const db = await createClient();
    const { error } = await db.from("campaign_spells").delete().eq("id", spellId).eq("campaign_id", campaignId);
    if (error) throw new Error(error.message);
    revalidatePath(libraryPath(campaignId));
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
