"use client";

import { useRef, useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { updateSessionSummary, generateSessionSummary } from "../actions";
import { Field, Input } from "@/components/ui/field";
import { RichTextField, type RichTextFieldHandle } from "@/components/rich-text/rich-text-field";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { MentionableEntity } from "@/lib/richtext";

/** Form di scrittura/modifica del resoconto, condiviso tra la tab "Resoconto" (sessione in corso) e la vista di sola lettura (sessione conclusa). */
export function ResocontoForm({
  campaignId,
  sessionId,
  summary,
  xpAwarded,
  autoXp,
  mentionable,
  showGenerate = true,
}: {
  campaignId: string;
  sessionId: string;
  summary: string | null;
  xpAwarded: number | null;
  autoXp: number;
  mentionable: MentionableEntity[];
  showGenerate?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const summaryRef = useRef<RichTextFieldHandle>(null);

  function handleGenerate() {
    setError(null);
    startTransition(async () => {
      const result = await generateSessionSummary(campaignId, sessionId);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.html) summaryRef.current?.setContent(result.html);
    });
  }

  return (
    <div>
      {showGenerate ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/30 bg-gold-soft/40 p-4">
          <div className="min-w-0 flex-1 basis-60">
            <p className="eyebrow text-[10px]">Il cronista</p>
            <p className="mt-0.5 text-sm text-text-muted">
              Una bozza dal titolo, dalla preparazione, dai combattimenti e dal diario del tavolo.
            </p>
          </div>
          <Button type="button" size="sm" onClick={handleGenerate} disabled={pending} className="shrink-0">
            <Sparkles size={14} />
            {pending ? "Scrittura in corso…" : "Genera bozza"}
          </Button>
        </div>
      ) : null}
      {error ? <p className="mb-3 text-sm text-danger">{error}</p> : null}

      <form action={updateSessionSummary.bind(null, campaignId, sessionId)}>
        <RichTextField
          ref={summaryRef}
          label="Resoconto della sessione"
          id="summary"
          name="summary"
          defaultValue={summary}
          mentionable={mentionable}
          campaignId={campaignId}
          minHeightClass="min-h-48"
          hint="Cosa è successo, come sono andate le cose, agganci per la prossima volta."
        />
        <Field
          label="Punti esperienza guadagnati"
          htmlFor="xp_awarded"
          hint={
            autoXp > 0
              ? `Calcolati dai combattimenti segnati come fatti (${autoXp}). Modificali pure.`
              : "Segna i combattimenti come fatti nella fase «Al tavolo» per un calcolo automatico, o inseriscili a mano."
          }
        >
          <Input
            id="xp_awarded"
            name="xp_awarded"
            type="number"
            min={0}
            defaultValue={xpAwarded ?? (autoXp || "")}
          />
        </Field>
        <SubmitButton size="sm">Salva resoconto</SubmitButton>
      </form>
    </div>
  );
}
