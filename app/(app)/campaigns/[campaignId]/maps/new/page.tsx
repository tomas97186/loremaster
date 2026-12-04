import { createClient } from "@/lib/db/client";
import type { Location } from "@/lib/db/types";
import { Field, Input, Select } from "@/components/ui/field";
import { ButtonLink } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { createMap } from "../actions";

export default async function NewMapPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignId: string }>;
  searchParams: Promise<{ location?: string }>;
}) {
  const { campaignId } = await params;
  const { location } = await searchParams;
  const supabase = await createClient();
  const { data: locations } = await supabase
    .from("locations")
    .select("id, name")
    .eq("campaign_id", campaignId)
    .order("name")
    .returns<Pick<Location, "id" | "name">[]>();

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-6 font-display text-2xl font-semibold text-text">Nuova mappa</h1>
      <form
        action={createMap.bind(null, campaignId)}
        className="rounded-xl border border-border bg-surface p-6"
      >
        <Field label="Nome" htmlFor="name">
          <Input id="name" name="name" required autoFocus placeholder="Es. Caverna dei goblin" />
        </Field>
        <Field label="Luogo collegato" htmlFor="location_id" hint="Facoltativo.">
          <Select id="location_id" name="location_id" defaultValue={location ?? ""}>
            <option value="">— Nessuno —</option>
            {(locations ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-sm text-text-muted">
          Immagine, griglia e muri si configurano nell&apos;editor subito dopo la creazione.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <ButtonLink href={`/campaigns/${campaignId}/maps`} variant="secondary">
            Annulla
          </ButtonLink>
          <SubmitButton>Crea mappa</SubmitButton>
        </div>
      </form>
    </div>
  );
}
