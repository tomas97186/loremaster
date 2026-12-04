"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { askSessionAssistant, clearSessionAssistantChat } from "../actions";
import { Send, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setAssistantOpen } from "./session-ui-store";
import { Textarea } from "@/components/ui/field";
import { MarkdownMessage } from "@/components/ai/markdown-message";
import type { AiMessage } from "@/lib/ai/gateway";
import { AI_PROVIDER_LABELS } from "@/lib/ai/provider-options";
import type { AiProvider } from "@/lib/db/types";

export function AiAssistantPanel({
  campaignId,
  sessionId,
  aiProvider: defaultProvider,
  initialMessages,
}: {
  campaignId: string;
  sessionId: string;
  aiProvider: AiProvider;
  initialMessages: AiMessage[];
}) {
  const [messages, setMessages] = useState<AiMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [provider, setProvider] = useState<AiProvider>(defaultProvider);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Scorre in fondo a ogni nuovo messaggio, all'attesa della risposta e al primo caricamento.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, pending, error]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const question = input.trim();
    if (!question) return;

    setInput("");
    setError(null);
    const nextMessages: AiMessage[] = [...messages, { role: "user", text: question }];
    setMessages(nextMessages);

    startTransition(async () => {
      const result = await askSessionAssistant(campaignId, sessionId, nextMessages, provider);
      if (result.error) {
        setError(result.error);
        return;
      }
      setMessages((prev) => [...prev, { role: "assistant", text: result.answer ?? "" }]);
    });
  }

  function handleClear() {
    if (!window.confirm("Eliminare la cronologia della chat di questa sessione?")) return;
    setMessages([]);
    setError(null);
    startTransition(async () => {
      await clearSessionAssistantChat(campaignId, sessionId);
    });
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card">
      <div className="flex items-center gap-2.5 border-b border-border/70 px-4 py-3">
        <span className="inline-flex size-8 items-center justify-center rounded-lg bg-gradient-accent text-on-accent">
          <Sparkles size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[17px] font-semibold leading-tight text-text">Assistente</h2>
          <select
            aria-label="Modello"
            value={provider}
            onChange={(e) => setProvider(e.target.value as AiProvider)}
            disabled={pending}
            className="-ml-0.5 max-w-full cursor-pointer truncate bg-transparent text-xs text-text-muted outline-none hover:text-text"
          >
            {(Object.keys(AI_PROVIDER_LABELS) as AiProvider[]).map((value) => (
              <option key={value} value={value}>
                {AI_PROVIDER_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        {messages.length > 0 ? (
          <button
            type="button"
            onClick={handleClear}
            disabled={pending}
            title="Cancella chat"
            aria-label="Cancella chat"
            className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-danger/10 hover:text-danger"
          >
            <Trash2 size={15} />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setAssistantOpen(false)}
          title="Chiudi assistente"
          aria-label="Chiudi assistente"
          className="rounded-lg p-1.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        >
          <X size={16} />
        </button>
      </div>

      <div ref={scrollRef} className="flex max-h-[calc(100vh-14rem)] min-h-72 flex-col gap-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="m-auto max-w-60 py-6 text-center">
            <p className="font-display text-base italic text-text">“Cosa vuoi sapere, Master?”</p>
            <p className="mt-1.5 text-xs text-text-muted">
              Idee per un incontro, come far reagire un NPC, cosa sappiamo finora…
            </p>
          </div>
        ) : (
          messages.map((message, i) =>
            message.role === "user" ? (
              <div
                key={i}
                className="self-end whitespace-pre-wrap rounded-2xl rounded-br-sm bg-accent px-4 py-2 text-sm text-on-accent"
              >
                {message.text}
              </div>
            ) : (
              <div
                key={i}
                className="self-start rounded-2xl rounded-bl-sm bg-surface-2 px-4 py-2 text-text"
              >
                <MarkdownMessage text={message.text} />
              </div>
            ),
          )
        )}
        {pending ? (
          <p className="flex items-center gap-1.5 text-xs text-text-muted">
            <Sparkles size={12} className="animate-pulse text-gold" />
            Consulto i tomi…
          </p>
        ) : null}
      </div>

      {error ? <p className="px-4 pb-2 text-sm text-danger">{error}</p> : null}

      <form onSubmit={handleSubmit} className="flex items-end gap-2 border-t border-border/70 p-3">
        <Textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Scrivi una domanda…"
          className="min-h-0"
          rows={1}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
        />
        <Button type="submit" size="icon" disabled={pending} aria-label="Invia" className="size-10">
          <Send />
        </Button>
      </form>
    </div>
  );
}
