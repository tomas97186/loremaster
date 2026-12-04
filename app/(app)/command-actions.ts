"use server";

import { createClient } from "@/lib/db/client";
import { getMentionableEntities } from "@/lib/db/mentionable";
import { ENTITY_TYPE_LABELS, mentionHref } from "@/lib/richtext";

export interface CommandEntity {
  id: string;
  name: string;
  /** Etichetta del tipo (NPC, Luogo, Sessione…). */
  kind: string;
  /** Chiave della sezione, per scegliere l'icona lato client. */
  section: string;
  href: string;
}

/**
 * Elenco leggero (id + nome) di tutto ciò che si può cercare in una campagna,
 * usato dalla palette comandi (Ctrl+K). Solo lettura: le query sono già
 * limitate ai dati dell'utente loggato dal client DB.
 */
export async function getCommandEntities(campaignId: string): Promise<CommandEntity[]> {
  const supabase = await createClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) return [];

  const [mentionable, { data: sessions }, { data: notes }] = await Promise.all([
    getMentionableEntities(supabase, campaignId),
    supabase
      .from("sessions")
      .select("id, title, session_number")
      .eq("campaign_id", campaignId)
      .returns<{ id: string; title: string; session_number: number | null }[]>(),
    supabase
      .from("lore_notes")
      .select("id, title")
      .eq("campaign_id", campaignId)
      .returns<{ id: string; title: string }[]>(),
  ]);

  const sectionByType = {
    npc: "npcs",
    location: "locations",
    faction: "factions",
    quest: "quests",
    character: "characters",
    item: "items",
  } as const;

  return [
    ...mentionable.map((e) => ({
      id: e.id,
      name: e.name,
      kind: ENTITY_TYPE_LABELS[e.type],
      section: sectionByType[e.type],
      href: mentionHref(campaignId, e.type, e.id),
    })),
    ...(sessions ?? []).map((s) => ({
      id: s.id,
      name: s.session_number ? `#${s.session_number} — ${s.title}` : s.title,
      kind: "Sessione",
      section: "sessions",
      href: `/campaigns/${campaignId}/sessions/${s.id}`,
    })),
    ...(notes ?? []).map((n) => ({
      id: n.id,
      name: n.title,
      kind: "Nota",
      section: "lore",
      href: `/campaigns/${campaignId}/lore/${n.id}`,
    })),
  ];
}
