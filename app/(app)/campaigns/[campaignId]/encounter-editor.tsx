import {
  createEncounter,
  updateEncounter,
  deleteEncounter,
  toggleEncounterCompleted,
  type EncounterScope,
} from "./encounter-actions";
import { Field, Input } from "@/components/ui/field";
import { RichTextField } from "@/components/rich-text/rich-text-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { Badge, Panel } from "@/components/ui/card";
import { ChevronRight, Plus, Swords } from "lucide-react";
import type { Encounter, EncounterMonster, Monster } from "@/lib/db/types";
import { createClient } from "@/lib/db/client";
import { encounterXp } from "@/lib/rules/dnd5e/statblock";
import { EncounterMonsters, type EncounterMonsterRow } from "./encounter-monsters";
import type { MentionableEntity } from "@/lib/richtext";

export async function EncounterEditor({
  campaignId,
  scope,
  encounters,
  mentionable,
}: {
  campaignId: string;
  scope: EncounterScope;
  encounters: Encounter[];
  mentionable: MentionableEntity[];
}) {
  const supabase = await createClient();
  const [{ data: links }, { data: monsters }] = await Promise.all([
    encounters.length
      ? supabase
          .from("encounter_monsters")
          .select("*")
          .in(
            "encounter_id",
            encounters.map((e) => e.id),
          )
          .order("created_at")
          .returns<EncounterMonster[]>()
      : Promise.resolve({ data: [] as EncounterMonster[] }),
    supabase
      .from("monsters")
      .select("id, name, cr, xp")
      .eq("campaign_id", campaignId)
      .order("name")
      .returns<Pick<Monster, "id" | "name" | "cr" | "xp">[]>(),
  ]);
  const options = (monsters ?? []).map((m) => ({ id: m.id, name: m.name, cr: Number(m.cr), xp: m.xp }));
  const byId = new Map(options.map((m) => [m.id, m]));
  const rowsFor = (encounterId: string): EncounterMonsterRow[] =>
    (links ?? []).flatMap((l) => {
      const m = l.encounter_id === encounterId ? byId.get(l.monster_id) : undefined;
      return m ? [{ monsterId: m.id, name: m.name, cr: m.cr, xp: m.xp, quantity: l.quantity }] : [];
    });

  return (
    <Panel
      icon={Swords}
      title="Combattimenti"
      actions={
        <form action={createEncounter.bind(null, campaignId, scope)}>
          <SubmitButton size="sm" variant="secondary" pendingText="Aggiunta…">
            <Plus />
            Aggiungi
          </SubmitButton>
        </form>
      }
    >
      {encounters.length > 0 ? (
        <div className="space-y-2">
          {encounters.map((encounter, i) => (
            <details
              key={encounter.id}
              className="group overflow-hidden rounded-xl border border-border bg-surface transition-colors open:border-border-strong"
            >
              <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 hover:bg-surface-2/60 [&::-webkit-details-marker]:hidden">
                <ChevronRight size={15} className="shrink-0 text-text-muted transition-transform group-open:rotate-90" />
                <span className="min-w-0 flex-1 truncate font-medium text-text">
                  {encounter.name || `Combattimento ${i + 1}`}
                </span>
                {encounter.completed ? <Badge tone="success">Fatto</Badge> : null}
                {(encounter.xp ?? encounterXp(rowsFor(encounter.id))) ? (
                  <Badge tone="gold">{encounter.xp ?? encounterXp(rowsFor(encounter.id))} PE</Badge>
                ) : null}
              </summary>
              <div className="border-t border-border bg-surface-2/30 p-4">
                <EncounterMonsters
                  campaignId={campaignId}
                  encounterId={encounter.id}
                  scope={scope}
                  rows={rowsFor(encounter.id)}
                  monsters={options}
                />
                <form action={updateEncounter.bind(null, campaignId, encounter.id, scope)}>
                  <div className="grid gap-x-4 sm:grid-cols-[1fr_auto]">
                    <Field label="Nome" htmlFor={`encounter-name-${encounter.id}`}>
                      <Input
                        id={`encounter-name-${encounter.id}`}
                        name="name"
                        placeholder={`Combattimento ${i + 1}`}
                        defaultValue={encounter.name ?? ""}
                      />
                    </Field>
                    <Field label="PE" htmlFor={`encounter-xp-${encounter.id}`}>
                      <Input
                        id={`encounter-xp-${encounter.id}`}
                        name="xp"
                        type="number"
                        min={0}
                        className="w-28"
                        defaultValue={encounter.xp ?? ""}
                      />
                    </Field>
                  </div>
                  <RichTextField
                    label="Nemici"
                    id={`encounter-enemies-${encounter.id}`}
                    name="enemies"
                    defaultValue={encounter.enemies}
                    mentionable={mentionable}
                    campaignId={campaignId}
                  />
                  <RichTextField
                    label="Premi"
                    id={`encounter-rewards-${encounter.id}`}
                    name="rewards"
                    defaultValue={encounter.rewards}
                    mentionable={mentionable}
                    campaignId={campaignId}
                    hint="Oggetti, oro, altri riconoscimenti."
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <SubmitButton size="sm">
                      Salva combattimento
                    </SubmitButton>
                  </div>
                </form>
                <div className="mt-2 flex justify-end gap-2">
                  <form
                    action={toggleEncounterCompleted.bind(
                      null,
                      campaignId,
                      encounter.id,
                      scope,
                      !encounter.completed,
                    )}
                  >
                    <SubmitButton size="sm" variant="secondary" pendingText="Aggiornamento…">
                      {encounter.completed ? "Segna da fare" : "Segna come fatto"}
                    </SubmitButton>
                  </form>
                  <form action={deleteEncounter.bind(null, campaignId, encounter.id, scope)}>
                    <ConfirmSubmitButton size="sm" confirmMessage="Eliminare questo combattimento?">
                      Elimina
                    </ConfirmSubmitButton>
                  </form>
                </div>
              </div>
            </details>
          ))}
        </div>
      ) : (
        <p className="text-sm text-text-muted">
          Nessun combattimento pianificato. Aggiungine uno con nemici, premi e PE: in gioco
          potrai segnarlo come fatto.
        </p>
      )}
    </Panel>
  );
}
