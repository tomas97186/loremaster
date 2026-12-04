import { Plus, Skull } from "lucide-react";
import { createClient } from "@/lib/db/client";
import type { Monster } from "@/lib/db/types";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { srdIndex } from "@/lib/monsters/srd";
import { BestiaryBrowser, type BestiaryRow } from "./bestiary-browser";

export default async function BestiaryPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const supabase = await createClient();
  const [{ data: monsters }, srd] = await Promise.all([
    supabase
      .from("monsters")
      .select("id, name, source, srd_key, cr, xp, creature_type, size, image_url")
      .eq("campaign_id", campaignId)
      .order("name")
      .returns<Pick<Monster, "id" | "name" | "source" | "srd_key" | "cr" | "xp" | "creature_type" | "size" | "image_url">[]>(),
    srdIndex(),
  ]);

  const rows: BestiaryRow[] = (monsters ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    source: m.source,
    srdKey: m.srd_key,
    crValue: Number(m.cr),
    xp: m.xp,
    type: m.creature_type ?? "",
    size: m.size ?? "medium",
    imageUrl: m.image_url,
  }));

  return (
    <div>
      <PageHeader
        icon={Skull}
        eyebrow={`${rows.length} ${rows.length === 1 ? "mostro" : "mostri"} nella campagna`}
        title="Bestiario"
        description="Mostri e blocchi statistiche: importa dalla SRD 5.2 o crea i tuoi."
        actions={
          <ButtonLink href={`/campaigns/${campaignId}/bestiary/new`}>
            <Plus />
            Nuovo mostro
          </ButtonLink>
        }
      />
      <BestiaryBrowser campaignId={campaignId} monsters={rows} srd={srd} />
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
        . Testi in inglese come nell&apos;originale.
      </p>
    </div>
  );
}
