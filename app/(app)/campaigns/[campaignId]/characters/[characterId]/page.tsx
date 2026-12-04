import { notFound } from "next/navigation";
import { createClient } from "@/lib/db/client";
import { getMentionableEntities } from "@/lib/db/mentionable";
import type { Character } from "@/lib/db/types";
import { Tabs } from "@/components/ui/tabs";
import { updateCharacter, deleteCharacter } from "../actions";
import { CharacterForm } from "../character-form";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { PlayerAccess } from "./player-access";
import { DmSheet } from "./dm-sheet";

export default async function EditCharacterPage({
  params,
}: {
  params: Promise<{ campaignId: string; characterId: string }>;
}) {
  const { campaignId, characterId } = await params;
  const supabase = await createClient();
  const [{ data: character }, mentionable] = await Promise.all([
    supabase.from("characters").select("*").eq("id", characterId).single<Character>(),
    getMentionableEntities(supabase, campaignId),
  ]);

  if (!character) notFound();

  const subtitle = [character.race, character.class, character.level ? `liv. ${character.level}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex items-center gap-4">
        {character.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={character.image_url} alt="" className="size-14 rounded-full object-cover ring-2 ring-border" />
        ) : null}
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-semibold text-text">{character.name}</h1>
          {subtitle || character.player_name ? (
            <p className="truncate text-sm text-text-muted">
              {[subtitle, character.player_name ? `giocato da ${character.player_name}` : null].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
      </div>
      <Tabs
        tabs={[
          {
            id: "sheet",
            label: "Scheda",
            content: <DmSheet campaignId={campaignId} characterId={characterId} />,
          },
          {
            id: "profile",
            label: "Profilo",
            content: (
              <div className="max-w-2xl">
                <CharacterForm
                  campaignId={campaignId}
                  action={updateCharacter.bind(null, campaignId, characterId)}
                  character={character}
                  mentionable={mentionable}
                />
                <form action={deleteCharacter.bind(null, campaignId, characterId)} className="mt-4 flex justify-end">
                  <ConfirmSubmitButton
                    size="sm"
                    confirmMessage={`Eliminare "${character.name}"? L'azione non è reversibile.`}
                  >
                    Elimina personaggio
                  </ConfirmSubmitButton>
                </form>
              </div>
            ),
          },
          {
            id: "player",
            label: "Giocatore",
            content: (
              <div className="max-w-2xl">
                <PlayerAccess campaignId={campaignId} character={character} />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
