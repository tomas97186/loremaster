import { Field, Input } from "@/components/ui/field";
import { ButtonLink } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import { createMonster } from "../actions";

export default async function NewMonsterPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-2 font-display text-2xl font-semibold text-text">Nuovo mostro</h1>
      <p className="mb-6 text-sm text-text-muted">
        Crea un blocco statistiche homebrew vuoto. Per partire da un mostro esistente, aggiungilo dal catalogo SRD e usa
        &quot;Duplica&quot;.
      </p>
      <form action={createMonster.bind(null, campaignId)} className="rounded-xl border border-border bg-surface p-6">
        <Field label="Nome" htmlFor="name">
          <Input id="name" name="name" required maxLength={200} placeholder="Es. Lupo d'ombra" autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <ButtonLink href={`/campaigns/${campaignId}/bestiary`} variant="ghost">
            Annulla
          </ButtonLink>
          <SubmitButton pendingText="Creazione…">Crea e modifica</SubmitButton>
        </div>
      </form>
    </div>
  );
}
