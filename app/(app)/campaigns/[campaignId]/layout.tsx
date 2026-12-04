import { notFound } from "next/navigation";
import { createClient } from "@/lib/db/client";
import type { Campaign } from "@/lib/db/types";

/**
 * La navigazione della campagna ora vive nella sidebar globale (AppShell);
 * questo layout si limita a verificare che la campagna esista e sia dell'utente.
 */
export default async function CampaignLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  const supabase = await createClient();
  const { data: campaign } = await supabase
    .from("campaigns")
    .select("id")
    .eq("id", campaignId)
    .single<Pick<Campaign, "id">>();

  if (!campaign) {
    notFound();
  }

  return <div className="min-w-0">{children}</div>;
}
