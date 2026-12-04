import { Check, Plus, X } from "lucide-react";
import { addSessionKeyPoint, toggleSessionKeyPoint, deleteSessionKeyPoint } from "../actions";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { cn } from "@/lib/utils";
import type { SessionKeyPoint } from "@/lib/db/types";

/** Scaletta dei momenti chiave: elenco numerato da spuntare durante il gioco. */
export function KeyPointsPanel({
  campaignId,
  sessionId,
  keyPoints,
  size = "md",
}: {
  campaignId: string;
  sessionId: string;
  keyPoints: SessionKeyPoint[];
  /** "lg" in gioco: righe più alte, facili da colpire al volo. */
  size?: "md" | "lg";
}) {
  return (
    <div>
      {keyPoints.length > 0 ? (
        <ol className="relative mb-4 space-y-1.5">
          {keyPoints.map((point, i) => (
            <li
              key={point.id}
              className={cn(
                "group flex items-center gap-3 rounded-xl border px-2.5 transition-colors",
                size === "lg" ? "py-2.5" : "py-1.5",
                point.done
                  ? "border-transparent bg-surface-2/60"
                  : "border-border bg-surface hover:border-border-strong",
              )}
            >
              <form action={toggleSessionKeyPoint.bind(null, campaignId, sessionId, point.id, !point.done)}>
                <button
                  type="submit"
                  aria-label={point.done ? "Segna come da fare" : "Segna come fatto"}
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full font-rune text-xs font-bold ring-1 ring-inset transition-all active:scale-90",
                    point.done
                      ? "bg-success text-white ring-transparent"
                      : "bg-gold-soft text-gold ring-gold/30 hover:bg-accent hover:text-on-accent hover:ring-transparent",
                  )}
                >
                  {point.done ? <Check size={15} strokeWidth={3} /> : i + 1}
                </button>
              </form>
              <p
                className={cn(
                  "min-w-0 flex-1 text-sm",
                  point.done ? "text-text-muted line-through decoration-text-muted/50" : "text-text",
                  size === "lg" && "text-[15px]",
                )}
              >
                {point.content}
              </p>
              <form action={deleteSessionKeyPoint.bind(null, campaignId, sessionId, point.id)}>
                <button
                  type="submit"
                  aria-label="Elimina punto chiave"
                  className="rounded-lg p-1 text-text-muted opacity-0 transition hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <X size={15} />
                </button>
              </form>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mb-4 text-sm text-text-muted">
          Nessun punto chiave: annota i momenti che non vuoi dimenticare al tavolo.
        </p>
      )}
      <form action={addSessionKeyPoint.bind(null, campaignId, sessionId)} className="flex gap-2">
        <Input type="text" name="content" placeholder="Aggiungi un momento chiave…" required autoComplete="off" />
        <SubmitButton size="sm" variant="secondary" pendingText="…" className="h-10">
          <Plus size={16} />
          <span className="sr-only sm:not-sr-only">Aggiungi</span>
        </SubmitButton>
      </form>
    </div>
  );
}
