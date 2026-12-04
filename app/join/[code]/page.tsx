import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/db/auth";
import { findInvite } from "@/lib/live/invites";
import { D20 } from "@/components/ui/d20";
import { JoinForms } from "./join-forms";

export const metadata = { title: "Unisciti alla partita · Loremaster" };

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [invite, user] = await Promise.all([findInvite(code), getCurrentUser()]);

  if (invite && user && invite.claimed_by === user.id) redirect(`/play/${invite.campaign_id}`);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm animate-fade-up">
        <span className="mb-6 inline-flex size-11 items-center justify-center rounded-2xl bg-gradient-accent text-on-accent shadow-lift">
          <D20 size={22} strokeWidth={1.9} />
        </span>
        {invite ? (
          <>
            <p className="eyebrow">{invite.campaign_name}</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-text">Unisciti alla partita</h1>
            <div className="my-6 flex items-center gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card">
              {invite.character_image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={invite.character_image} alt="" className="size-14 rounded-xl object-cover" />
              ) : (
                <span className="inline-flex size-14 items-center justify-center rounded-xl bg-accent-soft font-display text-xl font-bold text-accent-strong">
                  {invite.character_name.slice(0, 2).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <p className="text-xs text-text-muted">Giocherai come</p>
                <p className="truncate font-display text-lg font-semibold text-text">{invite.character_name}</p>
              </div>
            </div>
            {invite.claimed_by ? (
              <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
                Questo personaggio è già collegato a un giocatore. Se sei tu,{" "}
                <Link href="/login" className="underline">
                  accedi
                </Link>
                .
              </p>
            ) : (
              <JoinForms code={code} currentUser={user ? user.email : null} />
            )}
          </>
        ) : (
          <>
            <h1 className="font-display text-3xl font-bold text-text">Invito non valido</h1>
            <p className="mt-2 text-text-muted">
              Il link è scaduto o è già stato usato. Chiedi al DM di generarne uno nuovo, oppure{" "}
              <Link href="/login" className="text-accent underline">
                accedi
              </Link>{" "}
              se hai già un account.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
