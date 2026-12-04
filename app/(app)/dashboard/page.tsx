import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowRight, Clock, Plus, Search, Smartphone } from "lucide-react";
import { redirect } from "next/navigation";
import { playerCampaigns } from "@/lib/live/access";
import { createClient } from "@/lib/db/client";
import type { Campaign } from "@/lib/db/types";
import { EmptyState } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { stripHtml } from "@/lib/richtext";
import { formatRelative } from "@/lib/utils";
import { campaignGradient, initials } from "@/lib/navigation";

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("it-IT", { hour: "numeric", hour12: false, timeZone: "Europe/Rome" }).format(
      new Date(),
    ),
  );
  if (hour < 6) return "Notte fonda";
  if (hour < 13) return "Buongiorno";
  if (hour < 18) return "Buon pomeriggio";
  return "Buonasera";
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const { data: campaigns } = await supabase
    .from("campaigns")
    .select("*")
    .order("updated_at", { ascending: false })
    .returns<Campaign[]>();

  const list = campaigns ?? [];
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const playing = user ? await playerCampaigns(user.id) : [];
  // Chi gioca soltanto non ha nulla da fare qui: va al tavolo.
  if (list.length === 0 && playing.length > 0) redirect("/play");
  const playingCampaigns = [...new Map(playing.map((p) => [p.campaign_id, p])).values()];

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-border bg-surface p-6 shadow-card sm:p-10">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-accent/20 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 right-40 size-72 rounded-full bg-accent-2/15 blur-3xl"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-xl">
            <p className="eyebrow">{greeting()}, Master</p>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-tight sm:text-5xl">
              Quale mondo <span className="text-gradient">esploriamo</span> oggi?
            </h1>
            <p className="mt-3 text-text-muted">
              {list.length > 0
                ? `Hai ${list.length} ${list.length === 1 ? "campagna" : "campagne"} in corso. Riprendi da dove avevi lasciato.`
                : "Crea la tua prima campagna per iniziare a costruire il mondo, le sessioni e le note."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden items-center gap-2 rounded-xl border border-border bg-surface-2/60 px-3 py-2 text-xs text-text-muted sm:inline-flex">
              <Search size={14} /> Premi
              <kbd className="rounded-md border border-border bg-surface px-1.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
              per cercare
            </span>
            <ButtonLink href="/campaigns/new" size="lg">
              <Plus />
              Nuova campagna
            </ButtonLink>
          </div>
        </div>
      </section>

      {playingCampaigns.length > 0 ? (
        <section>
          <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-text">
            <Smartphone size={18} className="text-accent" /> Partecipi come giocatore
          </h2>
          <div className="flex flex-wrap gap-2">
            {playingCampaigns.map((c) => (
              <Link
                key={c.campaign_id}
                href={`/play/${c.campaign_id}`}
                className="rounded-xl border border-border bg-surface px-4 py-2 text-sm text-text shadow-card hover:border-accent/40"
              >
                {c.campaign_name} · <span className="text-text-muted">{c.character_name}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {list.length > 0 ? (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-xl font-bold">Le tue campagne</h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {list.map((campaign, i) => {
              const description = stripHtml(campaign.description);
              return (
                <Link
                  key={campaign.id}
                  href={`/campaigns/${campaign.id}`}
                  className="group stagger flex animate-fade-up flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-accent/40 hover:shadow-lift focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
                  style={{ "--i": i } as CSSProperties}
                >
                  <div
                    className="relative h-32 overflow-hidden"
                    style={{ background: campaignGradient(campaign.id, campaign.theme_color) }}
                  >
                    {campaign.cover_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={campaign.cover_image_url}
                        alt=""
                        className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <span
                        aria-hidden
                        className="absolute -bottom-6 -right-2 select-none font-display text-[96px] font-extrabold leading-none text-white/20 transition-transform duration-500 group-hover:-translate-x-2 group-hover:scale-110"
                      >
                        {initials(campaign.name)}
                      </span>
                    )}
                    <div className="absolute inset-0 bg-linear-to-t from-black/40 via-transparent to-transparent" />
                    {campaign.system ? (
                      <span className="absolute left-4 top-4 rounded-full bg-black/30 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white backdrop-blur-md">
                        {campaign.system}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="font-display text-lg font-bold text-text">{campaign.name}</h3>
                    {description ? (
                      <p className="mt-1.5 line-clamp-2 text-sm text-text-muted">{description}</p>
                    ) : null}
                    <div className="mt-auto flex items-center justify-between pt-4 text-xs text-text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock size={13} />
                        {formatRelative(campaign.updated_at) ?? "—"}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-accent opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 sm:-translate-x-1">
                        Apri <ArrowRight size={13} />
                      </span>
                    </div>
                  </div>
                </Link>
              );
            })}

            <Link
              href="/campaigns/new"
              className="group stagger flex min-h-56 animate-fade-up flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border-strong text-text-muted transition-all duration-200 hover:border-accent/60 hover:bg-accent-soft/40 hover:text-accent-strong"
              style={{ "--i": list.length } as CSSProperties}
            >
              <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-surface-2 transition-transform duration-300 group-hover:rotate-90">
                <Plus size={22} />
              </span>
              <span className="text-sm font-semibold">Nuova campagna</span>
            </Link>
          </div>
        </section>
      ) : (
        <EmptyState
          title="Nessuna campagna ancora"
          description="Ogni grande avventura inizia da una pagina bianca."
          action={
            <ButtonLink href="/campaigns/new">
              <Plus />
              Crea la prima campagna
            </ButtonLink>
          }
        />
      )}
    </div>
  );
}
