"use client";

import { useRef, useState, useTransition } from "react";
import { ScrollText, Sparkles, WandSparkles, X } from "lucide-react";
import { generateSessionPrep, updateSessionPrep } from "../actions";
import { RichTextField, type RichTextFieldHandle } from "@/components/rich-text/rich-text-field";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Textarea } from "@/components/ui/field";
import { AutosaveIndicator } from "@/components/ui/autosave-indicator";
import { useAutosave } from "@/lib/hooks/use-autosave";
import type { MentionableEntity } from "@/lib/richtext";
import { isEmptyHtml } from "@/lib/richtext";

export function SessionPrepForm({
  campaignId,
  sessionId,
  prepNotes,
  mentionable,
}: {
  campaignId: string;
  sessionId: string;
  prepNotes: string | null;
  mentionable: MentionableEntity[];
}) {
  const prepRef = useRef<RichTextFieldHandle>(null);
  const [prompt, setPrompt] = useState("");
  // Con le note vuote la generazione AI è il punto di partenza più probabile: la mostriamo aperta.
  const [aiOpen, setAiOpen] = useState(isEmptyHtml(prepNotes));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const { status, save } = useAutosave(async (html: string) => {
    const fd = new FormData();
    fd.set("prep_notes", html);
    await updateSessionPrep(campaignId, sessionId, fd);
  });

  function handleGenerate() {
    setError(null);
    startTransition(async () => {
      const result = await generateSessionPrep(campaignId, sessionId, prompt);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.prepNotes) prepRef.current?.setContent(result.prepNotes);
      setAiOpen(false);
    });
  }

  return (
    <Panel
      icon={ScrollText}
      title="Note di preparazione"
      actions={
        <>
          <AutosaveIndicator status={status} className="hidden sm:flex" />
          <Button
            type="button"
            size="sm"
            variant={aiOpen ? "secondary" : "ghost"}
            onClick={() => setAiOpen((v) => !v)}
            aria-expanded={aiOpen}
          >
            <WandSparkles />
            <span className="hidden sm:inline">Genera con AI</span>
          </Button>
        </>
      }
    >
      {aiOpen ? (
        <div className="relative mb-5 animate-fade-in overflow-hidden rounded-xl border border-gold/30 bg-gold-soft/40 p-4">
          <div className="mb-2 flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow text-[10px]">Ispirazione arcana</p>
              <p className="mt-0.5 text-sm text-text-muted">
                Scrivi un&apos;idea o un tema: verranno generate le note qui sotto, i punti chiave e i
                combattimenti, tenendo conto degli elementi in scena.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAiOpen(false)}
              aria-label="Chiudi"
              className="rounded-lg p-1 text-text-muted hover:bg-surface hover:text-text"
            >
              <X size={16} />
            </button>
          </div>
          <Textarea
            id="session-prep-prompt"
            aria-label="Idea per la sessione"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Es. i giocatori arrivano in città inseguiti dalla gilda dei ladri…"
            className="min-h-20 bg-surface"
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            {error ? <p className="text-sm text-danger">{error}</p> : <span />}
            <Button type="button" size="sm" onClick={handleGenerate} disabled={pending}>
              <Sparkles />
              {pending ? "Evocazione in corso…" : "Genera preparazione"}
            </Button>
          </div>
        </div>
      ) : null}

      <RichTextField
        ref={prepRef}
        label="Note di preparazione"
        hideLabel
        id="prep_notes"
        name="prep_notes"
        defaultValue={prepNotes}
        mentionable={mentionable}
        campaignId={campaignId}
        minHeightClass="min-h-56"
        hint="Scaletta, agganci narrativi, incontri previsti. Scrivi @ per citare NPC, luoghi e quest."
        onChangeHtml={(html) => save(html)}
      />
    </Panel>
  );
}
