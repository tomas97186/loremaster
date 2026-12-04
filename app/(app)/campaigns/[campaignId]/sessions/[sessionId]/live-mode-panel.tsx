import { Check, ChevronRight, Skull, Swords } from "lucide-react";
import { toggleEncounterCompleted } from "../../encounter-actions";
import { Badge, Panel } from "@/components/ui/card";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { isEmptyHtml } from "@/lib/richtext";
import { cn } from "@/lib/utils";
import type { Encounter } from "@/lib/db/types";

function RichSection({ label, html, campaignId }: { label: string; html: string | null; campaignId: string }) {
  if (isEmptyHtml(html)) return null;
  return (
    <div>
      <h3 className="eyebrow mb-1 text-[10px]">{label}</h3>
      <RichTextView html={html} campaignId={campaignId} />
    </div>
  );
}

/**
 * Combattimenti in gioco: si segnano come fatti con un clic (i PE confluiscono
 * nel resoconto), nemici e premi restano a portata di mano.
 * Con `readOnly` mostra solo l'esito, per le sessioni concluse.
 */
export function LiveEncounters({
  campaignId,
  sessionId,
  encounters,
  readOnly,
}: {
  campaignId: string;
  sessionId: string;
  encounters: Encounter[];
  readOnly?: boolean;
}) {
  const done = encounters.filter((e) => e.completed).length;

  return (
    <Panel
      icon={Swords}
      title="Combattimenti"
      actions={
        encounters.length > 0 ? (
          <span className="text-xs font-medium text-text-muted tabular-nums">
            {done}/{encounters.length} fatti
          </span>
        ) : null
      }
    >
      {encounters.length > 0 ? (
        <div className="space-y-2">
          {encounters.map((encounter, i) => {
            const hasDetails = !isEmptyHtml(encounter.enemies) || !isEmptyHtml(encounter.rewards);
            return (
              <details
                key={encounter.id}
                className={cn(
                  "group overflow-hidden rounded-xl border transition-colors",
                  encounter.completed ? "border-transparent bg-surface-2/60" : "border-border bg-surface",
                )}
              >
                <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
                  {readOnly ? (
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-lg",
                        encounter.completed ? "bg-success text-white" : "bg-surface-2 text-text-muted",
                      )}
                    >
                      {encounter.completed ? <Check size={16} strokeWidth={3} /> : <Skull size={16} />}
                    </span>
                  ) : (
                    <form
                      action={toggleEncounterCompleted.bind(
                        null,
                        campaignId,
                        encounter.id,
                        { sessionId },
                        !encounter.completed,
                      )}
                    >
                      <button
                        type="submit"
                        aria-label={encounter.completed ? "Segna come da fare" : "Segna come fatto"}
                        title={encounter.completed ? "Segna come da fare" : "Segna come fatto"}
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-all active:scale-90",
                          encounter.completed
                            ? "bg-success text-white ring-transparent"
                            : "bg-accent-soft text-accent-strong ring-accent/20 hover:bg-accent hover:text-on-accent",
                        )}
                      >
                        {encounter.completed ? <Check size={16} strokeWidth={3} /> : <Skull size={16} />}
                      </button>
                    </form>
                  )}
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate text-sm",
                      encounter.completed ? "text-text-muted line-through decoration-text-muted/50" : "font-medium text-text",
                    )}
                  >
                    {encounter.name || `Combattimento ${i + 1}`}
                  </span>
                  {encounter.xp ? <Badge tone="gold">{encounter.xp} PE</Badge> : null}
                  {hasDetails ? (
                    <ChevronRight size={15} className="shrink-0 text-text-muted transition-transform group-open:rotate-90" />
                  ) : null}
                </summary>
                {hasDetails ? (
                  <div className="grid gap-4 border-t border-border p-4 sm:grid-cols-2">
                    <RichSection label="Nemici" html={encounter.enemies} campaignId={campaignId} />
                    <RichSection label="Premi" html={encounter.rewards} campaignId={campaignId} />
                  </div>
                ) : null}
              </details>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-text-muted">Nessun combattimento pianificato.</p>
      )}
    </Panel>
  );
}
