"use server";

import { createClient } from "@/lib/db/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isEmptyHtml } from "@/lib/richtext";
import { withFlash } from "@/lib/utils";
import { newInviteCode } from "@/lib/live/invites";
import { publish } from "@/lib/live/bus";
import { readSheet } from "@/lib/rules/dnd5e/sheet";
import { classInfo } from "@/lib/rules/dnd5e/classes";
import { computeSheet } from "@/lib/rules/dnd5e/compute";

function optionalString(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "").trim();
  return value.length ? value : null;
}

function optionalRichText(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "");
  return isEmptyHtml(value) ? null : value;
}

/** Campi del profilo. Specie, classe e livello si gestiscono dalla scheda. */
function fieldsFrom(formData: FormData, campaignId: string) {
  return {
    campaign_id: campaignId,
    name: String(formData.get("name") ?? "").trim(),
    player_name: optionalString(formData, "player_name"),
    description: optionalRichText(formData, "description"),
    image_url: optionalString(formData, "image_url"),
    dm_notes: optionalRichText(formData, "dm_notes"),
  };
}

export async function createCharacter(campaignId: string, formData: FormData) {
  const fields = fieldsFrom(formData, campaignId);
  if (!fields.name) throw new Error("Il nome del personaggio è obbligatorio.");

  // Prima scheda a partire da specie/classe/livello del modulo di creazione.
  const levelRaw = Number(String(formData.get("level") ?? "").trim());
  const legacy = {
    race: optionalString(formData, "race"),
    class: optionalString(formData, "class"),
    level: Number.isInteger(levelRaw) && levelRaw > 0 ? Math.min(20, levelRaw) : null,
  };
  const sheet = readSheet({}, legacy);
  const info = classInfo(sheet.classes[0]?.key);
  // PF massimi 2024 al 1° livello: massimo del dado vita + mod. COS (qui 10 → +0); poi la media.
  const hpMax = info ? info.hitDie + (sheet.classes[0].level - 1) * (info.hitDie / 2 + 1) : 10;

  const supabase = await createClient();
  const { error } = await supabase.from("characters").insert({
    ...fields,
    ...legacy,
    sheet,
    hp_max: hpMax,
    hp_current: hpMax,
    initiative_bonus: computeSheet(sheet, { speed: 6, exhaustion: 0 }).initiativeBase,
  });
  if (error) throw new Error(error.message);
  await publish({ campaignId, kind: "sheet" });

  revalidatePath(`/campaigns/${campaignId}/characters`);
  redirect(withFlash(`/campaigns/${campaignId}/characters`, "Personaggio creato."));
}

export async function updateCharacter(
  campaignId: string,
  characterId: string,
  formData: FormData,
) {
  const fields = fieldsFrom(formData, campaignId);
  if (!fields.name) throw new Error("Il nome del personaggio è obbligatorio.");

  const supabase = await createClient();
  const { error } = await supabase
    .from("characters")
    .update(fields)
    .eq("id", characterId);
  if (error) throw new Error(error.message);
  await publish({ campaignId, kind: "sheet", characterId });

  revalidatePath(`/campaigns/${campaignId}/characters`);
  redirect(withFlash(`/campaigns/${campaignId}/characters`, "Personaggio salvato."));
}

export async function deleteCharacter(campaignId: string, characterId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("characters").delete().eq("id", characterId);
  if (error) throw new Error(error.message);

  revalidatePath(`/campaigns/${campaignId}/characters`);
  redirect(withFlash(`/campaigns/${campaignId}/characters`, "Personaggio eliminato."));
}

// ---------------------------------------------------------------------------
// accesso dei giocatori
// ---------------------------------------------------------------------------

export async function createCharacterInvite(campaignId: string, characterId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("characters")
    .update({ invite_code: newInviteCode() })
    .eq("id", characterId)
    .eq("campaign_id", campaignId);
  if (error) throw new Error(error.message);
  revalidatePath(`/campaigns/${campaignId}/characters/${characterId}`);
}

export async function revokeCharacterInvite(campaignId: string, characterId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("characters")
    .update({ invite_code: null })
    .eq("id", characterId)
    .eq("campaign_id", campaignId);
  if (error) throw new Error(error.message);
  revalidatePath(`/campaigns/${campaignId}/characters/${characterId}`);
}

export async function unlinkCharacterPlayer(campaignId: string, characterId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("campaign_players")
    .delete()
    .eq("character_id", characterId)
    .eq("campaign_id", campaignId);
  if (error) throw new Error(error.message);
  await publish({ campaignId, kind: "players" });
  revalidatePath(`/campaigns/${campaignId}/characters/${characterId}`);
}
