import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CalendarDays,
  ChevronLeft,
  Drama,
  Feather,
  ListChecks,
  ScrollText,
  Scale,
  Star,
  Swords,
  type LucideIcon,
} from "lucide-react";
import { createClient } from "@/lib/db/client";
import { getMentionableEntities } from "@/lib/db/mentionable";
import type {
  Session,
  SessionNote,
  SessionAiMessage,
  SessionKeyPoint,
  SessionLink,
  Encounter,
  AiProvider,
} from "@/lib/db/types";
import { Badge, Panel } from "@/components/ui/card";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { deleteSession } from "../actions";
import { QUEST_STATUS_LABELS, SESSION_STATUS_LABELS } from "@/lib/constants";
import { SessionDetailsForm } from "./session-details-form";
import { SessionLinksForm, type LocationFolder, type PickableItem } from "./session-links-form";
import { LiveEncounters } from "./live-mode-panel";
import { NotesPanel } from "./notes-panel";
import { KeyPointsPanel } from "./key-points-panel";
import { SessionPrepForm } from "./session-prep-form";
import { SessionTimer } from "./session-timer";
import { EncounterEditor } from "../../encounter-editor";
import { ResocontoForm } from "./resoconto-form";
import { ConcludedSessionView } from "./concluded-session-view";
import { AiAssistantPanel } from "./ai-assistant-panel";
import { ScenePanel, type SceneEntity } from "./scene-panel";
import { AssistantToggle, SessionSettingsButton, SessionWorkspace } from "./session-workspace";
import { phaseFromParam, type SessionPhase } from "./phases";
import { stripHtml, isEmptyHtml } from "@/lib/richtext";
import { cn, formatRelative, toRoman } from "@/lib/utils";

const STATUS_TONE = {
  planned: "accent",
  completed: "success",
  skipped: "neutral",
} as const;

function formatSessionDate(value: string) {
  return new Date(value).toLocaleString("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  });
}

/** Vero se la sessione è in corso più o meno adesso: da un'ora prima a sei ore dopo l'inizio. */
function isHappeningNow(scheduledAt: string | null) {
  if (!scheduledAt) return false;
  const diff = Date.now() - new Date(scheduledAt).getTime();
  return diff > -60 * 60 * 1000 && diff < 6 * 60 * 60 * 1000;
}

function MetaChip({ icon: Icon, children, title }: { icon: LucideIcon; children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/70 px-3 py-1 text-xs text-text-muted backdrop-blur"
    >
      <Icon size={13} className="text-gold" />
      {children}
    </span>
  );
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="min-w-32 flex-1">
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="text-text-muted">{label}</span>
        <span className="font-semibold tabular-nums text-text">
          {done}/{total}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-gradient-accent transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default async function SessionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignId: string; sessionId: string }>;
  searchParams: Promise<{ fase?: string | string[] }>;
}) {
  const { campaignId, sessionId } = await params;
  const { fase } = await searchParams;
  const supabase = await createClient();

  const [
    { data: session },
    { data: notes },
    { data: keyPoints },
    { data: links },
    { data: encounters },
    { data: npcs },
    { data: locations },
    { data: quests },
    { data: characters },
    { data: factions },
    { data: items },
    { data: settings },
    { data: aiMessages },
    mentionable,
  ] = await Promise.all([
    supabase.from("sessions").select("*").eq("id", sessionId).single<Session>(),
    supabase
      .from("session_notes")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: false })
      .returns<SessionNote[]>(),
    supabase
      .from("session_key_points")
      .select("*")
      .eq("session_id", sessionId)
      .order("position")
      .returns<SessionKeyPoint[]>(),
    supabase
      .from("session_links")
      .select("*")
      .eq("session_id", sessionId)
      .returns<SessionLink[]>(),
    supabase
      .from("encounters")
      .select("*")
      .eq("session_id", sessionId)
      .order("position")
      .returns<Encounter[]>(),
    supabase
      .from("npcs")
      .select("id, name, role, location_id, description, public_notes, dm_notes, image_url")
      .eq("campaign_id", campaignId)
      .order("name"),
    supabase
      .from("locations")
      .select("id, name, type, description, parent_id, public_notes, dm_notes, image_url")
      .eq("campaign_id", campaignId)
      .order("name"),
    supabase
      .from("quests")
      .select("id, title, status, location_id, description, public_notes, dm_notes")
      .eq("campaign_id", campaignId)
      .order("title"),
    supabase
      .from("characters")
      .select("id, name, description")
      .eq("campaign_id", campaignId)
      .order("name"),
    supabase
      .from("factions")
      .select("id, name, description")
      .eq("campaign_id", campaignId)
      .order("name"),
    supabase
      .from("items")
      .select("id, name, location_id, description")
      .eq("campaign_id", campaignId)
      .order("name"),
    supabase.from("user_settings").select("ai_provider").maybeSingle(),
    supabase
      .from("session_ai_messages")
      .select("role, content")
      .eq("session_id", sessionId)
      .order("created_at")
      .returns<Pick<SessionAiMessage, "role" | "content">[]>(),
    getMentionableEntities(supabase, campaignId),
  ]);

  if (!session) notFound();

  const preview = (html: string | null) => {
    const text = stripHtml(html);
    if (!text) return null;
    return text.length > 220 ? `${text.slice(0, 220)}…` : text;
  };

  const linkedByType = new Map<string, string[]>();
  for (const link of links ?? []) {
    const ids = linkedByType.get(link.entity_type) ?? [];
    ids.push(link.entity_id);
    linkedByType.set(link.entity_type, ids);
  }
  const linkedIds = (type: string) => linkedByType.get(type) ?? [];

  // --- dati per il selettore degli elementi in scena (invariato) -----------
  const npcItems: (PickableItem & { location_id: string | null })[] = (npcs ?? []).map((n) => ({
    id: n.id,
    name: n.name,
    sub: n.role,
    description: preview(n.description),
    location_id: n.location_id,
  }));
  const questItems: (PickableItem & { location_id: string | null })[] = (quests ?? []).map((q) => ({
    id: q.id,
    name: q.title,
    sub: QUEST_STATUS_LABELS[q.status] ?? q.status,
    description: preview(q.description),
    location_id: q.location_id,
  }));
  const itemItems: (PickableItem & { location_id: string | null })[] = (items ?? []).map((i) => ({
    id: i.id,
    name: i.name,
    description: preview(i.description),
    location_id: i.location_id,
  }));

  const childLocationsByParent = new Map<string | null, typeof locations>();
  for (const l of locations ?? []) {
    const key = l.parent_id;
    if (!childLocationsByParent.has(key)) childLocationsByParent.set(key, []);
    childLocationsByParent.get(key)!.push(l);
  }

  const buildLocationFolder = (l: NonNullable<typeof locations>[number]): LocationFolder => ({
    location: { id: l.id, name: l.name, sub: l.type, description: preview(l.description) },
    selected: linkedIds("location").includes(l.id),
    npcs: npcItems.filter((n) => n.location_id === l.id),
    quests: questItems.filter((q) => q.location_id === l.id),
    items: itemItems.filter((i) => i.location_id === l.id),
    children: (childLocationsByParent.get(l.id) ?? []).map(buildLocationFolder),
  });

  const locationFolders: LocationFolder[] = (childLocationsByParent.get(null) ?? []).map(
    buildLocationFolder,
  );

  const unassigned = {
    npcs: npcItems.filter((n) => !n.location_id),
    quests: questItems.filter((q) => !q.location_id),
    items: itemItems.filter((i) => !i.location_id),
  };

  const selectedIds = {
    npc: linkedIds("npc"),
    quest: linkedIds("quest"),
    item: linkedIds("item"),
  };

  const flatGroups = [
    {
      key: "character" as const,
      label: "Personaggi",
      items: (characters ?? []).map((c) => ({ id: c.id, name: c.name, description: preview(c.description) })),
      selected: linkedIds("character"),
    },
    {
      key: "faction" as const,
      label: "Fazioni",
      items: (factions ?? []).map((f) => ({ id: f.id, name: f.name, description: preview(f.description) })),
      selected: linkedIds("faction"),
    },
  ];

  // --- elementi in scena, con quanto serve per la scheda rapida ------------
  const isLinked = (type: string, id: string) => linkedIds(type).includes(id);
  const scene: SceneEntity[] = [
    ...(npcs ?? [])
      .filter((n) => isLinked("npc", n.id))
      .map((n) => ({ ...n, type: "npc" as const, sub: n.role })),
    ...(locations ?? [])
      .filter((l) => isLinked("location", l.id))
      .map((l) => ({ ...l, type: "location" as const, sub: l.type })),
    ...(quests ?? [])
      .filter((q) => isLinked("quest", q.id))
      .map((q) => ({ ...q, name: q.title, type: "quest" as const })),
    ...(characters ?? [])
      .filter((c) => isLinked("character", c.id))
      .map((c) => ({ ...c, type: "character" as const })),
    ...(factions ?? [])
      .filter((f) => isLinked("faction", f.id))
      .map((f) => ({ ...f, type: "faction" as const })),
    ...(items ?? [])
      .filter((i) => isLinked("item", i.id))
      .map((i) => ({ ...i, type: "item" as const })),
  ];

  const allEncounters = encounters ?? [];
  const allKeyPoints = keyPoints ?? [];
  const allNotes = notes ?? [];
  const encountersDone = allEncounters.filter((e) => e.completed).length;
  const keyPointsDone = allKeyPoints.filter((k) => k.done).length;
  const autoXp = allEncounters.filter((e) => e.completed).reduce((sum, e) => sum + (e.xp ?? 0), 0);
  const plannedXp = allEncounters.reduce((sum, e) => sum + (e.xp ?? 0), 0);
  const xp = session.xp_awarded ?? (autoXp || null);

  const hasSummary = !isEmptyHtml(session.summary);

  const initialPhase: SessionPhase =
    phaseFromParam(fase) ??
    (session.status === "completed" ? "recap" : isHappeningNow(session.scheduled_at) ? "live" : "prep");

  const scenePicker = (
    <SessionLinksForm
      campaignId={campaignId}
      sessionId={sessionId}
      locationFolders={locationFolders}
      unassigned={unassigned}
      selectedIds={selectedIds}
      flatGroups={flatGroups}
    />
  );

  // --- intestazione -----------------------------------------------------------
  const hero = (
    <section className="frame-gold relative mb-6 overflow-hidden rounded-3xl bg-surface px-6 py-7 sm:px-9 sm:py-8">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full bg-accent/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-36 right-48 size-72 rounded-full bg-accent-2/10 blur-3xl" />
      {session.session_number ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-8 right-6 select-none font-rune text-[150px] font-bold leading-none text-gold/10 sm:text-[190px]"
        >
          {toRoman(session.session_number)}
        </span>
      ) : null}

      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/campaigns/${campaignId}/sessions`}
              className="eyebrow inline-flex items-center gap-0.5 transition-colors hover:text-accent"
            >
              <ChevronLeft size={13} />
              Sessioni
            </Link>
            {session.session_number ? (
              <span className="eyebrow text-text-muted">· Sessione {toRoman(session.session_number)}</span>
            ) : null}
            <Badge tone={STATUS_TONE[session.status]}>{SESSION_STATUS_LABELS[session.status]}</Badge>
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight text-text sm:text-[40px]">
            {session.title}
          </h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {session.scheduled_at ? (
              <MetaChip icon={CalendarDays} title={formatRelative(session.scheduled_at) ?? undefined}>
                <span className="first-letter:uppercase">{formatSessionDate(session.scheduled_at)}</span>
                <span className="hidden text-text-muted/70 sm:inline">· {formatRelative(session.scheduled_at)}</span>
              </MetaChip>
            ) : (
              <MetaChip icon={CalendarDays}>Data da decidere</MetaChip>
            )}
            {xp ? (
              <MetaChip icon={Star}>
                <span className="font-semibold text-text">{xp}</span> PE
              </MetaChip>
            ) : plannedXp ? (
              <MetaChip icon={Star} title="PE dei combattimenti pianificati">
                fino a <span className="font-semibold text-text">{plannedXp}</span> PE
              </MetaChip>
            ) : null}
            {allKeyPoints.length > 0 ? (
              <MetaChip icon={ListChecks}>
                {keyPointsDone}/{allKeyPoints.length} momenti
              </MetaChip>
            ) : null}
            {allEncounters.length > 0 ? (
              <MetaChip icon={Swords}>
                {encountersDone}/{allEncounters.length} combattimenti
              </MetaChip>
            ) : null}
            {scene.length > 0 ? <MetaChip icon={Drama}>{scene.length} in scena</MetaChip> : null}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasSummary ? null : <AssistantToggle />}
          <SessionSettingsButton>
            <SessionDetailsForm campaignId={campaignId} session={session} />
            <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-danger/25 bg-danger/5 p-3">
              <p className="text-sm text-text-muted">Eliminare la sessione e tutto il suo contenuto?</p>
              <form action={deleteSession.bind(null, campaignId, sessionId)}>
                <ConfirmSubmitButton
                  size="sm"
                  confirmMessage={`Eliminare la sessione "${session.title}"? L'azione non è reversibile.`}
                >
                  Elimina
                </ConfirmSubmitButton>
              </form>
            </div>
          </SessionSettingsButton>
        </div>
      </div>
    </section>
  );

  if (hasSummary) {
    return (
      <div>
        {hero}
        <ConcludedSessionView
          campaignId={campaignId}
          sessionId={sessionId}
          prepNotes={session.prep_notes}
          encounters={allEncounters}
          keyPoints={allKeyPoints}
          scene={scene}
          notes={allNotes}
          summary={session.summary}
          xpAwarded={session.xp_awarded}
          mentionable={mentionable}
        />
      </div>
    );
  }

  const twoColumns = "grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_320px] @4xl:items-start";

  // --- Fase I: preparazione ---------------------------------------------------
  const prep = (
    <div className={twoColumns}>
      <div className="min-w-0 space-y-6">
        <SessionPrepForm
          campaignId={campaignId}
          sessionId={sessionId}
          prepNotes={session.prep_notes}
          mentionable={mentionable}
        />
        <Panel icon={ListChecks} title="Momenti chiave">
          <KeyPointsPanel campaignId={campaignId} sessionId={sessionId} keyPoints={allKeyPoints} />
        </Panel>
        <EncounterEditor
          campaignId={campaignId}
          scope={{ sessionId }}
          encounters={allEncounters}
          mentionable={mentionable}
        />
      </div>
      <aside className="min-w-0 space-y-6">
        <ScenePanel campaignId={campaignId} entities={scene} editor={scenePicker} />
      </aside>
    </div>
  );

  // --- Fase II: al tavolo -----------------------------------------------------
  const live = (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card">
        <SessionTimer sessionId={sessionId} />
        <div className="flex min-w-64 flex-1 flex-wrap items-center gap-5 sm:max-w-md">
          <Progress label="Momenti chiave" done={keyPointsDone} total={allKeyPoints.length} />
          <Progress label="Combattimenti" done={encountersDone} total={allEncounters.length} />
        </div>
      </div>
      <div className={twoColumns}>
        <div className="min-w-0 space-y-6">
          <Panel icon={ListChecks} title="Momenti chiave">
            <KeyPointsPanel campaignId={campaignId} sessionId={sessionId} keyPoints={allKeyPoints} size="lg" />
          </Panel>
          <LiveEncounters campaignId={campaignId} sessionId={sessionId} encounters={allEncounters} />
          {!isEmptyHtml(session.prep_notes) ? (
            <Panel icon={ScrollText} title="Note di preparazione">
              <RichTextView html={session.prep_notes} campaignId={campaignId} />
            </Panel>
          ) : null}
        </div>
        <aside className="min-w-0 space-y-6">
          <Panel icon={Feather} title="Diario del tavolo">
            <NotesPanel campaignId={campaignId} sessionId={sessionId} notes={allNotes} />
          </Panel>
          <ScenePanel campaignId={campaignId} entities={scene} editor={scenePicker} />
        </aside>
      </div>
    </div>
  );

  // --- Fase III: resoconto ----------------------------------------------------
  const recap = (
    <div className={twoColumns}>
      <div className="min-w-0">
        <Panel icon={Feather} title="Cronaca della sessione">
          <ResocontoForm
            campaignId={campaignId}
            sessionId={sessionId}
            summary={session.summary}
            xpAwarded={session.xp_awarded}
            autoXp={autoXp}
            mentionable={mentionable}
          />
        </Panel>
      </div>
      <aside className="min-w-0 space-y-6">
        <Panel icon={Scale} title="Bilancio">
          <dl className="space-y-3 text-sm">
            {[
              ["Momenti chiave", `${keyPointsDone}/${allKeyPoints.length}`],
              ["Combattimenti", `${encountersDone}/${allEncounters.length}`],
              ["PE dai combattimenti", autoXp ? `${autoXp}` : "—"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt className="text-text-muted">{label}</dt>
                <dd className={cn("font-semibold tabular-nums text-text")}>{value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel icon={Feather} title="Diario del tavolo">
          <NotesPanel campaignId={campaignId} sessionId={sessionId} notes={allNotes} readOnly />
        </Panel>
      </aside>
    </div>
  );

  return (
    <div>
      {hero}
      <SessionWorkspace
        initialPhase={initialPhase}
        done={{
          prep: !isEmptyHtml(session.prep_notes) || allKeyPoints.length > 0,
          live: session.status === "completed" || encountersDone > 0 || keyPointsDone > 0,
          recap: hasSummary,
        }}
        prep={prep}
        live={live}
        recap={recap}
        assistant={
          <AiAssistantPanel
            campaignId={campaignId}
            sessionId={sessionId}
            aiProvider={(settings?.ai_provider as AiProvider) ?? "gemini"}
            initialMessages={(aiMessages ?? []).map((m) => ({ role: m.role, text: m.content }))}
          />
        }
      />
    </div>
  );
}
