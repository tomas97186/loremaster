"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { forwardRef, useCallback, useImperativeHandle, useState } from "react";
import { Label } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { buildExtensions, richTextContentClass } from "./extensions";
import { RichTextToolbar } from "./toolbar";
import type { MentionableEntity } from "@/lib/richtext";

export interface RichTextFieldHandle {
  /** Sostituisce il contenuto dell'editor (es. dopo un arricchimento AI). */
  setContent: (html: string) => void;
}

export const RichTextField = forwardRef<
  RichTextFieldHandle,
  {
    label: string;
    id: string;
    name: string;
    defaultValue?: string | null;
    mentionable: MentionableEntity[];
    campaignId: string;
    hint?: string;
    /** Etichetta solo per gli screen reader (quando il titolo è già nell'intestazione della scheda). */
    hideLabel?: boolean;
    /** Classe per l'altezza minima dell'area di scrittura (default min-h-24). */
    minHeightClass?: string;
    /** Chiamata a ogni modifica del contenuto (anche programmatica via setContent), utile per il salvataggio automatico. */
    onChangeHtml?: (html: string) => void;
  }
>(function RichTextField(
  {
    label,
    id,
    name,
    defaultValue,
    mentionable,
    campaignId,
    hint,
    hideLabel,
    minHeightClass = "min-h-24",
    onChangeHtml,
  },
  ref,
) {
  const [html, setHtml] = useState(defaultValue ?? "");

  const updateHtml = useCallback(
    (nextHtml: string) => {
      setHtml(nextHtml);
      onChangeHtml?.(nextHtml);
    },
    [onChangeHtml],
  );

  const editor = useEditor({
    immediatelyRender: false,
    extensions: buildExtensions({ mentionable, campaignId, editable: true }),
    content: defaultValue ?? "",
    editorProps: {
      attributes: {
        id,
        class: cn(richTextContentClass, minHeightClass, "px-3 py-2 focus:outline-none"),
      },
    },
    onUpdate: ({ editor }) => updateHtml(editor.getHTML()),
  });

  useImperativeHandle(
    ref,
    () => ({
      setContent: (nextHtml: string) => {
        editor?.commands.setContent(nextHtml);
        updateHtml(nextHtml);
      },
    }),
    [editor, updateHtml],
  );

  return (
    <div className="mb-4">
      <Label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </Label>
      <div className="overflow-hidden rounded-xl border border-border bg-surface transition-shadow focus-within:border-accent/50 focus-within:ring-4 focus-within:ring-accent/10">
        {editor ? <RichTextToolbar editor={editor} /> : null}
        <EditorContent editor={editor} />
      </div>
      <input type="hidden" name={name} value={html} />
      {hint ? <p className="mt-1 text-xs text-text-muted">{hint}</p> : null}
    </div>
  );
});
