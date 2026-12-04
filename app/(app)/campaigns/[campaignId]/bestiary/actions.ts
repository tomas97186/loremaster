"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/db/client";
import type { Monster } from "@/lib/db/types";
import { withFlash } from "@/lib/utils";
import { StatblockSchema, emptyStatblock, readStatblock, type Statblock } from "@/lib/rules/dnd5e/statblock";
import { monsterColumns } from "@/lib/monsters/server";
import { srdMonster } from "@/lib/monsters/srd";

const uuid = z.uuid();

function bestiaryPath(campaignId: string) {
  return `/campaigns/${campaignId}/bestiary`;
}

async function insertMonster(
  campaignId: string,
  fields: { name: string; source: "srd" | "homebrew"; srd_key: string | null; statblock: Statblock; image_url?: string | null },
) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("monsters")
    .insert({
      campaign_id: campaignId,
      name: fields.name,
      source: fields.source,
      srd_key: fields.srd_key,
      image_url: fields.image_url ?? null,
      statblock: JSON.stringify(fields.statblock),
      ...monsterColumns(fields.statblock),
    })
    .select("id")
    .single<Pick<Monster, "id">>();
  if (error || !data) throw new Error(error?.message ?? "Creazione non riuscita.");
  return data.id;
}

/** Nuovo mostro homebrew vuoto: apre subito l'editor. */
export async function createMonster(campaignId: string, formData?: FormData) {
  uuid.parse(campaignId);
  const name = String(formData?.get("name") ?? "").trim().slice(0, 200) || "Nuovo mostro";
  const id = await insertMonster(campaignId, {
    name,
    source: "homebrew",
    srd_key: null,
    statblock: emptyStatblock(),
  });
  revalidatePath(bestiaryPath(campaignId));
  redirect(`${bestiaryPath(campaignId)}/${id}?edit=1`);
}

/**
 * Copia una voce SRD nel bestiario della campagna. Se è già stata importata
 * (e non modificata come copia) restituisce quella esistente.
 */
export async function importSrdMonster(campaignId: string, srdKey: string): Promise<{ id: string; name: string; created: boolean }> {
  uuid.parse(campaignId);
  z.string().min(1).max(80).parse(srdKey);
  const srd = await srdMonster(srdKey);
  if (!srd) throw new Error("Voce SRD non trovata.");

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("monsters")
    .select("id, name")
    .eq("campaign_id", campaignId)
    .eq("srd_key", srdKey)
    .maybeSingle<Pick<Monster, "id" | "name">>();
  if (existing) return { ...existing, created: false };

  const id = await insertMonster(campaignId, { name: srd.name, source: "srd", srd_key: srd.key, statblock: srd.statblock });
  revalidatePath(bestiaryPath(campaignId));
  return { id, name: srd.name, created: true };
}

/** Blocco statistiche di una voce SRD (anteprima nel catalogo). */
export async function getSrdStatblock(srdKey: string): Promise<{ name: string; statblock: Statblock } | null> {
  z.string().min(1).max(80).parse(srdKey);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error("Non autenticato.");
  const srd = await srdMonster(srdKey);
  return srd ? { name: srd.name, statblock: srd.statblock } : null;
}

export async function duplicateMonster(campaignId: string, monsterId: string) {
  uuid.parse(monsterId);
  const supabase = await createClient();
  const { data: m } = await supabase
    .from("monsters")
    .select("*")
    .eq("id", monsterId)
    .eq("campaign_id", campaignId)
    .maybeSingle<Monster>();
  if (!m) throw new Error("Mostro non trovato.");
  const id = await insertMonster(campaignId, {
    name: `${m.name} (copia)`,
    source: "homebrew",
    srd_key: null,
    image_url: m.image_url,
    statblock: readStatblock(m.statblock),
  });
  revalidatePath(bestiaryPath(campaignId));
  redirect(withFlash(`${bestiaryPath(campaignId)}/${id}?edit=1`, "Copia creata: ora puoi modificarla."));
}

const SaveSchema = z.object({
  name: z.string().trim().min(1).max(200),
  image_url: z.string().max(2000).nullable(),
  statblock: StatblockSchema,
});

/**
 * Salvataggio dall'editor (autosave). Modificare una voce importata dalla SRD
 * la rende homebrew: la voce originale si può sempre reimportare.
 */
export async function saveMonster(campaignId: string, monsterId: string, input: z.input<typeof SaveSchema>) {
  uuid.parse(monsterId);
  const { name, image_url, statblock } = SaveSchema.parse(input);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("monsters")
    .update({
      name,
      image_url,
      statblock: JSON.stringify(statblock),
      source: "homebrew",
      srd_key: null,
      ...monsterColumns(statblock),
    })
    .eq("id", monsterId)
    .eq("campaign_id", campaignId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("Mostro non trovato.");
  revalidatePath(bestiaryPath(campaignId));
}

export async function deleteMonster(campaignId: string, monsterId: string) {
  uuid.parse(monsterId);
  const supabase = await createClient();
  const { error } = await supabase.from("monsters").delete().eq("id", monsterId).eq("campaign_id", campaignId);
  if (error) throw new Error(error.message);
  revalidatePath(bestiaryPath(campaignId));
  redirect(withFlash(bestiaryPath(campaignId), "Mostro eliminato."));
}
