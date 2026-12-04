import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/db/client";
import { FlashToast } from "@/components/ui/flash-toast";
import { AppShell, type ShellCampaign } from "@/components/shell/app-shell";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Elenco leggero per la sidebar, il selettore campagna e la ricerca rapida.
  const { data: campaigns } = await supabase
    .from("campaigns")
    .select("id, name, system, theme_color")
    .order("updated_at", { ascending: false })
    .returns<ShellCampaign[]>();

  return (
    <>
      <AppShell campaigns={campaigns ?? []} userEmail={user.email}>
        {children}
      </AppShell>
      <Suspense fallback={null}>
        <FlashToast />
      </Suspense>
    </>
  );
}
