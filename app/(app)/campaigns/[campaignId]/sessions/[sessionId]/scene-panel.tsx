"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Drama, Pencil } from "lucide-react";
import { Badge, Panel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { sectionBySegment } from "@/lib/navigation";
import { QUEST_STATUS_LABELS, QUEST_STATUS_TONES } from "@/lib/constants";
import { ENTITY_TYPE_LABELS, ENTITY_TYPE_PATH, isEmptyHtml, mentionHref } from "@/lib/richtext";
import { cn } from "@/lib/utils";
import type { SessionLinkEntityType } from "@/lib/db/types";

export interface SceneEntity {
  id: string;
  type: SessionLinkEntityType;
  name: string;
  /** Ruolo dell'NPC, tipo di luogo, stato della quest... */
  sub?: string | null;
  status?: string | null;
  image_url?: string | null;
  description?: string | null;
  public_notes?: string | null;
  dm_notes?: string | null;
}

const ORDER: SessionLinkEntityType[] = ["npc", "location", "quest", "character", "faction", "item"];
const GROUP_LABELS: Record<SessionLinkEntityType, string> = {
  npc: "NPC",
  location: "Luoghi",
  quest: "Quest",
  character: "Personaggi",
  faction: "Fazioni",
  item: "Oggetti",
};

function iconFor(type: SessionLinkEntityType) {
  return sectionBySegment(ENTITY_TYPE_PATH[type])?.icon ?? Drama;
}

function RichSection({ label, html, campaignId }: { label: string; html?: string | null; campaignId: string }) {
  if (isEmptyHtml(html)) return null;
  return (
    <div className="mt-4 border-t border-border pt-3">
      <h3 className="eyebrow mb-1.5 text-[10px]">{label}</h3>
      <RichTextView html={html ?? null} campaignId={campaignId} />
    </div>
  );
}

/**
 * Gli elementi che entrano in gioco nella sessione. Un clic apre la scheda
 * rapida (senza lasciare la pagina); "Scegli" apre il selettore completo.
 */
export function ScenePanel({
  campaignId,
  entities,
  editor,
  variant = "list",
}: {
  campaignId: string;
  entities: SceneEntity[];
  /** Il form di selezione, mostrato in un modale. Assente = sola lettura. */
  editor?: ReactNode;
  /** "tiles": riquadri grandi, comodi al tavolo. */
  variant?: "list" | "tiles";
}) {
  const [selected, setSelected] = useState<SceneEntity | null>(null);
  const [editing, setEditing] = useState(false);

  const groups = ORDER.map((type) => ({
    type,
    items: entities.filter((e) => e.type === type),
  })).filter((g) => g.items.length > 0);

  return (
    <Panel
      icon={Drama}
      title="In scena"
      actions={
        editor ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil />
            Scegli
          </Button>
        ) : null
      }
    >
      {groups.length === 0 ? (
        <div className="text-sm text-text-muted">
          <p>Nessun elemento in scena.</p>
          {editor ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="mt-2 font-medium text-accent hover:underline"
            >
              Scegli NPC, luoghi e quest per questa sessione
            </button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(({ type, items }) => {
            const Icon = iconFor(type);
            return (
              <div key={type}>
                <p className="eyebrow mb-1.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                  <Icon size={12} className="text-gold" />
                  {GROUP_LABELS[type]}
                  <span className="font-sans font-medium tracking-normal">· {items.length}</span>
                </p>
                <ul className={cn(variant === "tiles" ? "grid gap-1.5 sm:grid-cols-2" : "space-y-1")}>
                  {items.map((entity) => (
                    <li key={entity.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(entity)}
                        className={cn(
                          "group flex w-full items-center gap-2.5 rounded-xl border border-transparent text-left transition-colors hover:border-border hover:bg-surface-2/70",
                          variant === "tiles" ? "border-border bg-surface px-3 py-2.5" : "px-2 py-1.5",
                        )}
                      >
                        {entity.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={entity.image_url} alt="" className="size-7 shrink-0 rounded-lg object-cover" />
                        ) : (
                          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-2 font-rune text-[11px] font-bold text-text-muted ring-1 ring-inset ring-border group-hover:text-accent">
                            {entity.name.charAt(0)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text">{entity.name}</span>
                          {entity.sub ? (
                            <span className="block truncate text-xs text-text-muted">{entity.sub}</span>
                          ) : null}
                        </span>
                        {type === "quest" && entity.status ? (
                          <Badge tone={QUEST_STATUS_TONES[entity.status]}>
                            {QUEST_STATUS_LABELS[entity.status]}
                          </Badge>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={
          selected ? (
            <div>
              <p className="eyebrow text-[10px]">{ENTITY_TYPE_LABELS[selected.type]}</p>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-semibold text-text">{selected.name}</h2>
                {selected.type === "quest" && selected.status ? (
                  <Badge tone={QUEST_STATUS_TONES[selected.status]}>
                    {QUEST_STATUS_LABELS[selected.status]}
                  </Badge>
                ) : selected.sub ? (
                  <Badge tone="gold" className="normal-case tracking-normal">
                    {selected.sub}
                  </Badge>
                ) : null}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div>
            {selected.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={selected.image_url}
                alt=""
                className="mb-4 max-h-56 w-full rounded-xl border border-border object-cover"
              />
            ) : null}
            {isEmptyHtml(selected.description) ? (
              <p className="text-sm text-text-muted">Nessuna descrizione ancora.</p>
            ) : (
              <RichTextView html={selected.description ?? null} campaignId={campaignId} />
            )}
            <RichSection label="Informazioni pubbliche" html={selected.public_notes} campaignId={campaignId} />
            <RichSection label="Note del DM" html={selected.dm_notes} campaignId={campaignId} />
            <Link
              href={mentionHref(campaignId, selected.type, selected.id)}
              className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              Apri pagina completa
              <ArrowUpRight size={14} />
            </Link>
          </div>
        ) : null}
      </Modal>

      {editor ? (
        <Modal open={editing} onClose={() => setEditing(false)} title="Chi e cosa entra in scena" size="lg">
          {editor}
        </Modal>
      ) : null}
    </Panel>
  );
}
