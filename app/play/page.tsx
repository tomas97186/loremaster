import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getCurrentUser } from "@/lib/db/auth";
import { playerCampaigns } from "@/lib/live/access";
import { D20 } from "@/components/ui/d20";
import { signOut } from "@/app/(auth)/actions";

/** Elenco delle partite del giocatore (con una sola partita si entra direttamente). */
export default async function PlayIndexPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const rows = await playerCampaigns(user.id);
  const campaigns = [...new Map(rows.map((r) => [r.campaign_id, r])).values()];
  if (campaigns.length === 1) redirect(`/play/${campaigns[0].campaign_id}`);

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pb-8 pt-[max(2rem,env(safe-area-inset-top))]">
      <span className="mb-6 inline-flex size-11 items-center justify-center rounded-2xl bg-gradient-accent text-on-accent shadow-lift">
        <D20 size={22} strokeWidth={1.9} />
      </span>
      <h1 className="font-display text-3xl font-bold text-text">Le tue partite</h1>
      <p className="mt-1 text-text-muted">Ciao {user.email}, scegli dove giocare.</p>

      {campaigns.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-border bg-surface p-4 text-sm text-text-muted">
          Non partecipi ancora a nessuna partita. Chiedi al DM il codice QR del tuo personaggio.
        </p>
      ) : (
        <ul className="mt-8 space-y-2">
          {campaigns.map((c) => (
            <li key={c.campaign_id}>
              <Link
                href={`/play/${c.campaign_id}`}
                className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card active:scale-[0.99]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-lg font-semibold text-text">{c.campaign_name}</p>
                  <p className="truncate text-sm text-text-muted">
                    {rows
                      .filter((r) => r.campaign_id === c.campaign_id)
                      .map((r) => r.character_name)
                      .join(", ")}
                  </p>
                </div>
                <ChevronRight className="text-text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <form action={signOut} className="mt-auto pt-10">
        <button type="submit" className="text-sm text-text-muted underline">
          Esci
        </button>
      </form>
    </div>
  );
}
