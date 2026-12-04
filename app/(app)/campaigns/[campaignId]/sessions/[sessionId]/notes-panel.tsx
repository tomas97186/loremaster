import { Feather, X } from "lucide-react";
import { addSessionNote, deleteSessionNote } from "../actions";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { SessionNote } from "@/lib/db/types";

function time(value: string) {
  return new Date(value).toLocaleString("it-IT", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Rome",
  });
}

/** Diario delle note rapide prese al tavolo, dalla più recente. */
export function NotesPanel({
  campaignId,
  sessionId,
  notes,
  readOnly,
}: {
  campaignId: string;
  sessionId: string;
  notes: SessionNote[];
  readOnly?: boolean;
}) {
  return (
    <div>
      {readOnly ? null : (
        <form action={addSessionNote.bind(null, campaignId, sessionId)} className="mb-4 flex gap-2">
          <div className="relative flex-1">
            <Feather
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <Input
              type="text"
              name="content"
              placeholder="Cosa è appena successo?"
              required
              autoComplete="off"
              className="pl-9"
            />
          </div>
          <SubmitButton size="sm" pendingText="…" className="h-10">
            Annota
          </SubmitButton>
        </form>
      )}
      {notes.length > 0 ? (
        <ul className="relative space-y-3 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-border">
          {notes.map((note) => (
            <li key={note.id} className="group relative flex items-start gap-3 pl-5">
              <span className="absolute left-0 top-1.5 size-[11px] rounded-full border-2 border-gold bg-surface" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[10px] uppercase tracking-wide text-text-muted">
                  {time(note.created_at)}
                </p>
                <p className="text-sm text-text">{note.content}</p>
              </div>
              {readOnly ? null : (
                <form action={deleteSessionNote.bind(null, campaignId, sessionId, note.id)}>
                  <button
                    type="submit"
                    aria-label="Elimina nota"
                    className="rounded-lg p-1 text-text-muted opacity-0 transition hover:bg-danger/10 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100"
                  >
                    <X size={14} />
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">
          {readOnly ? "Nessuna nota presa durante il gioco." : "Il diario è vuoto: annota qui gli imprevisti mentre giochi."}
        </p>
      )}
    </div>
  );
}
