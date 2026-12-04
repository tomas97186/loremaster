import Link from "next/link";
import type { CSSProperties } from "react";
import { ArrowRight, CalendarDays, Plus, ScrollText, Settings2, Sparkles } from "lucide-react";
import { createClient } from "@/lib/db/client";
import { getMentionableEntities } from "@/lib/db/mentionable";
import type { Campaign, Quest, Session } from "@/lib/db/types";
import { Card, Badge, EmptyState } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { formatRelative } from "@/lib/utils";
import { CampaignEditForm } from "./campaign-edit-form";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { campaignGradient, initials, sectionBySegment } from "@/lib/navigation";
import { isEmptyHtml } from "@/lib/richtext";

const STAT_TABLES = [
  { table: "locations", label: "Luoghi" },
  { table: "npcs", label: "NPC" },
  { table: "characters", label: "Personaggi" },
  { table: "factions", label: "Fazioni" },
  { table: "quests", label: "Quest" },
  { table: "items", label: "Oggetti" },
] as const;

function SessionDate({ value }: { value: string | null }) {
  if (!value) {
    return (
      <div className="flex size-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-surface-2 text-text-muted ring-1 ring-inset ring-border">
        <CalendarDays size={22} />
        <span className="mt-1 text-[10px] font-semibold uppercase">Da fissare</span>
      </div>
    );
  }
  const d = new Date(value);
  const month = d.toLocaleDateString("it-IT", { month: "short" }).replace(".", "");
  return (
    <div className="flex size-20 shrink-0 flex-col items-center justify-center overflow-hidden rounded-2xl bg-gradient-accent text-white shadow-lift">
      <span className="text-[11px] font-semibold uppercase tracking-wider opacity-85">{month}</span>
      <span className="font-display text-3xl font-bold leading-none">{d.getDate()}</span>
    </div>
  );
}

export default async function CampaignOverviewPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = await params;
  const supabase = await createClient();

  const [{ data: campaign }, stats, { data: nextSession }, { data: activeQuests }, mentionable] =
    await Promise.all([
      supabase.from("campaigns").select("*").eq("id", campaignId).single<Campaign>(),
      Promise.all(
        STAT_TABLES.map(async ({ table }) => {
          const { count } = await supabase
            .from(table)
            .select("id", { count: "exact", head: true })
            .eq("campaign_id", campaignId);
          return count ?? 0;
        }),
      ),
      supabase
        .from("sessions")
        .select("*")
        .eq("campaign_id", campaignId)
        .eq("status", "planned")
        .order("scheduled_at", { ascending: true, nullsFirst: false })
        .limit(1)
        .maybeSingle<Session>(),
      supabase
        .from("quests")
        .select("*")
        .eq("campaign_id", campaignId)
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .limit(5)
        .returns<Quest[]>(),
      getMentionableEntities(supabase, campaignId),
    ]);

  if (!campaign) return null;

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section
        className="relative overflow-hidden rounded-3xl shadow-lift"
        style={{ background: campaignGradient(campaign.id, campaign.theme_color) }}
      >
        {campaign.cover_image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={campaign.cover_image_url}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="pointer-events-none absolute -bottom-10 right-4 select-none font-display text-[180px] font-extrabold leading-none text-white/15"
          >
            {initials(campaign.name)}
          </span>
        )}
        <div className="absolute inset-0 bg-linear-to-tr from-black/65 via-black/25 to-transparent" />
        <div className="relative flex min-h-56 flex-col justify-end gap-5 p-6 sm:p-10">
          <div>
            <span className="inline-flex rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white ring-1 ring-inset ring-white/20 backdrop-blur-md">
              {campaign.system ?? "Campagna"}
            </span>
            <h1 className="mt-3 font-display text-3xl font-bold text-white drop-shadow-sm sm:text-5xl">
              {campaign.name}
            </h1>
            {campaign.updated_at ? (
              <p className="mt-1 text-sm text-white/75">
                Ultima modifica {formatRelative(campaign.updated_at)}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/campaigns/${campaignId}/sessions/new`}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-neutral-900 shadow-lg transition-all hover:bg-white/90 active:scale-[0.97]"
            >
              <Plus size={16} /> Nuova sessione
            </Link>
            <Link
              href={`/campaigns/${campaignId}/assistant`}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-semibold text-white ring-1 ring-inset ring-white/25 backdrop-blur-md transition-all hover:bg-white/25 active:scale-[0.97]"
            >
              <Sparkles size={16} /> Assistente
            </Link>
          </div>
        </div>
      </section>

      {!isEmptyHtml(campaign.description) ? (
        <Card className="p-6">
          <RichTextView html={campaign.description} campaignId={campaignId} />
        </Card>
      ) : null}

      {/* Statistiche */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {STAT_TABLES.map(({ table, label }, i) => {
          const Icon = sectionBySegment(table)?.icon;
          return (
            <Link
              key={table}
              href={`/campaigns/${campaignId}/${table}`}
              className="group stagger animate-fade-up rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
              style={{ "--i": i } as CSSProperties}
            >
              <Card interactive className="flex h-full flex-col gap-3 p-4">
                <div className="flex items-center justify-between">
                  {Icon ? (
                    <span className="inline-flex size-9 items-center justify-center rounded-xl bg-accent-soft text-accent-strong transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                      <Icon size={18} />
                    </span>
                  ) : null}
                  <ArrowRight
                    size={15}
                    className="-translate-x-1 text-text-muted opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                  />
                </div>
                <div>
                  <p className="font-display text-3xl font-bold tabular-nums text-text">{stats[i]}</p>
                  <p className="text-sm text-text-muted">{label}</p>
                </div>
              </Card>
            </Link>
          );
        })}
      </section>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="p-6 lg:col-span-3">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-text">Prossima sessione</h2>
            <Link
              href={`/campaigns/${campaignId}/sessions`}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              Tutte <ArrowRight size={14} />
            </Link>
          </div>
          {nextSession ? (
            <Link
              href={`/campaigns/${campaignId}/sessions/${nextSession.id}`}
              className="group flex items-center gap-5 rounded-2xl border border-border bg-surface-2/40 p-4 transition-all hover:border-accent/40 hover:bg-accent-soft/40"
            >
              <SessionDate value={nextSession.scheduled_at} />
              <div className="min-w-0 flex-1">
                {nextSession.session_number ? (
                  <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    Sessione #{nextSession.session_number}
                  </p>
                ) : null}
                <p className="truncate font-display text-xl font-bold text-text">
                  {nextSession.title}
                </p>
                <p className="mt-0.5 text-sm text-text-muted">
                  {nextSession.scheduled_at
                    ? `${new Date(nextSession.scheduled_at).toLocaleString("it-IT", {
                        weekday: "long",
                        hour: "2-digit",
                        minute: "2-digit",
                      })} · ${formatRelative(nextSession.scheduled_at)}`
                    : "Data da definire"}
                </p>
              </div>
              <ArrowRight
                size={18}
                className="shrink-0 text-text-muted transition-all group-hover:translate-x-1 group-hover:text-accent"
              />
            </Link>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="Nessuna sessione pianificata"
              description="Prepara la prossima sessione quando vuoi."
              action={
                <ButtonLink
                  href={`/campaigns/${campaignId}/sessions/new`}
                  size="sm"
                  variant="secondary"
                >
                  <Plus /> Pianifica sessione
                </ButtonLink>
              }
            />
          )}
        </Card>

        <Card className="p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-text">Quest attive</h2>
            <Link
              href={`/campaigns/${campaignId}/quests`}
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              Tutte <ArrowRight size={14} />
            </Link>
          </div>
          {activeQuests && activeQuests.length > 0 ? (
            <ul className="space-y-1.5">
              {activeQuests.map((quest) => (
                <li key={quest.id}>
                  <Link
                    href={`/campaigns/${campaignId}/quests/${quest.id}`}
                    className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2"
                  >
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-gold-soft text-gold">
                      <ScrollText size={15} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">
                      {quest.title}
                    </span>
                    <Badge tone="accent">Attiva</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={ScrollText}
              title="Nessuna quest attiva"
              action={
                <ButtonLink
                  href={`/campaigns/${campaignId}/quests/new`}
                  size="sm"
                  variant="secondary"
                >
                  <Plus /> Aggiungi quest
                </ButtonLink>
              }
            />
          )}
        </Card>
      </div>

      <details
        id="impostazioni"
        className="group scroll-mt-6 rounded-2xl border border-border bg-surface shadow-card"
      >
        <summary className="flex cursor-pointer select-none list-none items-center gap-3 px-6 py-5 [&::-webkit-details-marker]:hidden">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-surface-2 text-text-muted">
            <Settings2 size={18} />
          </span>
          <span className="flex-1">
            <span className="block font-display text-lg font-bold text-text">
              Impostazioni campagna
            </span>
            <span className="block text-sm text-text-muted">
              Nome, sistema, ambientazione e note del DM.
            </span>
          </span>
          <ArrowRight
            size={18}
            className="text-text-muted transition-transform duration-200 group-open:rotate-90"
          />
        </summary>
        <div className="border-t border-border p-6">
          <CampaignEditForm campaign={campaign} mentionable={mentionable} />
        </div>
      </details>
    </div>
  );
}
