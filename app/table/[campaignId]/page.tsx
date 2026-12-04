import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/db/auth";
import { getPool } from "@/lib/db/pool";
import { TableView } from "./table-view";

export const metadata = { title: "Tavolo · Loremaster" };

/** Vista per il proiettore: solo il DM proprietario può aprirla. */
export default async function TablePage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { rows } = await getPool().query<{ name: string }>(
    "select name from campaigns where id = $1 and owner_id = $2",
    [campaignId, user.id],
  );
  if (!rows[0]) notFound();
  return <TableView campaignId={campaignId} campaignName={rows[0].name} />;
}
