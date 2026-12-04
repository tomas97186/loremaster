"use client";

import { useState } from "react";
import { BookOpenText, Pencil } from "lucide-react";
import { ResocontoForm } from "./resoconto-form";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { stripHtml, type MentionableEntity } from "@/lib/richtext";
import { cn } from "@/lib/utils";

/** Cronaca di una sessione conclusa, in sola lettura, con un pulsante per modificarla. */
export function ResocontoSection({
  campaignId,
  sessionId,
  summary,
  xpAwarded,
  mentionable,
}: {
  campaignId: string;
  sessionId: string;
  summary: string | null;
  xpAwarded: number | null;
  mentionable: MentionableEntity[];
}) {
  const [editing, setEditing] = useState(false);
  // Il capolettera ha senso solo su un testo di qualche riga.
  const longText = (stripHtml(summary)?.length ?? 0) > 240;

  return (
    <Panel
      icon={BookOpenText}
      title={editing ? "Modifica resoconto" : "Cronaca della sessione"}
      actions={
        editing ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Annulla
          </Button>
        ) : (
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil />
            Modifica
          </Button>
        )
      }
    >
      {editing ? (
        <ResocontoForm
          campaignId={campaignId}
          sessionId={sessionId}
          summary={summary}
          xpAwarded={xpAwarded}
          autoXp={0}
          mentionable={mentionable}
          showGenerate={false}
        />
      ) : (
        <RichTextView
          html={summary}
          campaignId={campaignId}
          className={cn("text-[15px] leading-relaxed [&_p]:mb-3", longText && "drop-cap")}
        />
      )}
    </Panel>
  );
}
