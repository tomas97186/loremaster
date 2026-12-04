import { Wand2 } from "lucide-react";
import { createClient } from "@/lib/db/client";
import { PageHeader } from "@/components/ui/page-header";
import { readCampaignSpell, srdSpellIndex } from "@/lib/spells/server";
import { SpellLibrary, type CampaignSpellRow } from "./spell-library";

export default async function SpellsPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const db = await createClient();
  const [{ data }, srd] = await Promise.all([
    db
      .from("campaign_spells")
      .select("id, name, level, data")
      .eq("campaign_id", campaignId)
      .order("level")
      .order("name")
      .returns<{ id: string; name: string; level: number; data: unknown }[]>(),
    srdSpellIndex(),
  ]);
  const campaign: CampaignSpellRow[] = (data ?? []).map((r) => ({ id: r.id, spell: readCampaignSpell(r) }));

  return (
    <div>
      <PageHeader
        icon={Wand2}
        eyebrow={`${campaign.length} homebrew · ${srd.length} SRD`}
        title="Incantesimi"
        description="Il compendio da cui i giocatori scelgono gli incantesimi della scheda. Aggiungi qui quelli che non sono nella SRD."
      />
      <SpellLibrary campaignId={campaignId} campaign={campaign} srd={srd} />
      <p className="mt-8 text-xs text-text-muted">
        Il catalogo include materiale del System Reference Document 5.2 (&quot;SRD 5.2&quot;) di Wizards of the Coast LLC,
        disponibile su{" "}
        <a className="underline" href="https://www.dndbeyond.com/srd" target="_blank" rel="noreferrer">
          dndbeyond.com/srd
        </a>
        , con licenza{" "}
        <a className="underline" href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">
          CC-BY-4.0
        </a>
        . Nomi tradotti in italiano, descrizioni in inglese come nell&apos;originale.
      </p>
    </div>
  );
}
