import { Check, ChevronRight, Feather, ListChecks, ScrollText } from "lucide-react";
import { ResocontoSection } from "./resoconto-section";
import { LiveEncounters } from "./live-mode-panel";
import { NotesPanel } from "./notes-panel";
import { ScenePanel, type SceneEntity } from "./scene-panel";
import { IconTile, Panel } from "@/components/ui/card";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { isEmptyHtml, type MentionableEntity } from "@/lib/richtext";
import { cn } from "@/lib/utils";
import type { Encounter, SessionNote, SessionKeyPoint } from "@/lib/db/types";

/**
 * Sessione conclusa (resoconto già scritto): la cronaca al centro, tutto il
 * resto come materiale di consultazione a lato. Solo il resoconto resta modificabile.
 */
export function ConcludedSessionView({
  campaignId,
  sessionId,
  prepNotes,
  encounters,
  keyPoints,
  scene,
  notes,
  summary,
  xpAwarded,
  mentionable,
}: {
  campaignId: string;
  sessionId: string;
  prepNotes: string | null;
  encounters: Encounter[];
  keyPoints: SessionKeyPoint[];
  scene: SceneEntity[];
  notes: SessionNote[];
  summary: string | null;
  xpAwarded: number | null;
  mentionable: MentionableEntity[];
}) {
  return (
    <div className="@container">
      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_340px] @4xl:items-start">
        <div className="min-w-0 space-y-6">
          <ResocontoSection
            campaignId={campaignId}
            sessionId={sessionId}
            summary={summary}
            xpAwarded={xpAwarded}
            mentionable={mentionable}
          />

          {!isEmptyHtml(prepNotes) ? (
            <details className="group rounded-2xl border border-border bg-surface shadow-card">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 [&::-webkit-details-marker]:hidden">
                <IconTile icon={ScrollText} size="sm" />
                <span className="flex-1 font-display text-[17px] font-semibold text-text">
                  Note di preparazione
                </span>
                <ChevronRight size={16} className="text-text-muted transition-transform group-open:rotate-90" />
              </summary>
              <div className="border-t border-border/70 p-5">
                <RichTextView html={prepNotes} campaignId={campaignId} />
              </div>
            </details>
          ) : null}

          {encounters.length > 0 ? (
            <LiveEncounters campaignId={campaignId} sessionId={sessionId} encounters={encounters} readOnly />
          ) : null}
        </div>

        <aside className="min-w-0 space-y-6">
          {keyPoints.length > 0 ? (
            <Panel icon={ListChecks} title="Momenti chiave">
              <ol className="space-y-2">
                {keyPoints.map((point, i) => (
                  <li key={point.id} className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        "mt-px flex size-5 shrink-0 items-center justify-center rounded-full font-rune text-[10px] font-bold",
                        point.done ? "bg-success text-white" : "bg-surface-2 text-text-muted ring-1 ring-inset ring-border",
                      )}
                    >
                      {point.done ? <Check size={11} strokeWidth={3.5} /> : i + 1}
                    </span>
                    <p className={cn("text-sm", point.done ? "text-text" : "text-text-muted line-through")}>
                      {point.content}
                    </p>
                  </li>
                ))}
              </ol>
            </Panel>
          ) : null}

          {scene.length > 0 ? <ScenePanel campaignId={campaignId} entities={scene} /> : null}

          <Panel icon={Feather} title="Diario del tavolo">
            <NotesPanel campaignId={campaignId} sessionId={sessionId} notes={notes} readOnly />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
