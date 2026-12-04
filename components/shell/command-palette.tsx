"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  CornerDownLeft,
  FolderOpen,
  LayoutDashboard,
  Loader2,
  Plus,
  Search,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CAMPAIGN_SECTIONS,
  sectionBySegment,
  sectionHref,
} from "@/lib/navigation";
import { getCommandEntities, type CommandEntity } from "@/app/(app)/command-actions";
import type { ShellCampaign } from "./app-shell";

interface PaletteItem {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  href: string;
  group: string;
}

const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function CommandPalette({
  open,
  onClose,
  campaigns,
  campaignId,
}: {
  open: boolean;
  onClose: () => void;
  campaigns: ShellCampaign[];
  campaignId: string | null;
}) {
  // Indice delle entità per campagna: ricaricato a ogni apertura (così include
  // ciò che è stato appena creato), mostrando nel frattempo l'ultimo noto.
  const [entities, setEntities] = useState<Record<string, CommandEntity[]>>({});

  useEffect(() => {
    if (!open || !campaignId) return;
    let cancelled = false;
    getCommandEntities(campaignId)
      .then((rows) => {
        if (!cancelled) setEntities((prev) => ({ ...prev, [campaignId]: rows }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, campaignId]);

  if (!open || typeof document === "undefined") return null;

  return (
    <PaletteDialog
      onClose={onClose}
      campaigns={campaigns}
      campaignId={campaignId}
      entities={campaignId ? entities[campaignId] : undefined}
    />
  );
}

/** Montato solo quando la palette è aperta: ricerca e selezione ripartono da zero. */
function PaletteDialog({
  onClose,
  campaigns,
  campaignId,
  entities,
}: {
  onClose: () => void;
  campaigns: ShellCampaign[];
  campaignId: string | null;
  entities: CommandEntity[] | undefined;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const loading = Boolean(campaignId) && entities === undefined;

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const currentCampaign = campaigns.find((c) => c.id === campaignId);

  const items = useMemo<PaletteItem[]>(() => {
    const base: PaletteItem[] = [];

    if (campaignId) {
      for (const s of CAMPAIGN_SECTIONS) {
        if (s.soon) continue;
        base.push({
          id: `go-${s.key}`,
          label: s.label,
          hint: currentCampaign?.name,
          icon: s.icon,
          href: sectionHref(campaignId, s),
          group: "Vai a",
        });
      }
      for (const s of CAMPAIGN_SECTIONS) {
        if (!s.newLabel) continue;
        base.push({
          id: `new-${s.key}`,
          label: s.newLabel,
          icon: Plus,
          href: `${sectionHref(campaignId, s)}/new`,
          group: "Crea",
        });
      }
    }

    base.push(
      { id: "dash", label: "Dashboard", icon: LayoutDashboard, href: "/dashboard", group: "Generale" },
      { id: "settings", label: "Impostazioni", icon: Settings, href: "/settings", group: "Generale" },
      { id: "new-campaign", label: "Nuova campagna", icon: Plus, href: "/campaigns/new", group: "Generale" },
    );

    for (const c of campaigns) {
      base.push({
        id: `camp-${c.id}`,
        label: c.name,
        hint: c.system ?? undefined,
        icon: FolderOpen,
        href: `/campaigns/${c.id}`,
        group: "Campagne",
      });
    }

    const q = normalize(query.trim());
    if (!q) return base.filter((i) => i.group !== "Campagne" || campaigns.length <= 6);

    const matches = base.filter((i) => normalize(i.label).includes(q));
    const entityMatches = (entities ?? [])
      .filter((e) => normalize(e.name).includes(q))
      .sort((a, b) => {
        // Prima chi inizia con la query, poi in ordine alfabetico.
        const as = normalize(a.name).startsWith(q) ? 0 : 1;
        const bs = normalize(b.name).startsWith(q) ? 0 : 1;
        return as - bs || a.name.localeCompare(b.name, "it");
      })
      .slice(0, 40)
      .map<PaletteItem>((e) => ({
        id: `ent-${e.section}-${e.id}`,
        label: e.name,
        hint: e.kind,
        icon: sectionBySegment(e.section)?.icon ?? Search,
        href: e.href,
        group: "Risultati",
      }));

    return [...entityMatches, ...matches];
  }, [query, campaignId, campaigns, entities, currentCampaign]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  // Raggruppa preservando l'ordine.
  const groups: { name: string; items: (PaletteItem & { index: number })[] }[] = [];
  items.forEach((item, index) => {
    let g = groups.find((x) => x.name === item.group);
    if (!g) groups.push((g = { name: item.group, items: [] }));
    g.items.push({ ...item, index });
  });

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
      <div
        className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cerca"
        className="relative w-full max-w-xl animate-scale-in overflow-hidden rounded-2xl border border-border bg-surface shadow-pop"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          {loading ? (
            <Loader2 size={18} className="animate-spin text-text-muted" />
          ) : (
            <Search size={18} className="text-text-muted" />
          )}
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={
              campaignId
                ? `Cerca in ${currentCampaign?.name ?? "campagna"}, oppure un comando…`
                : "Cerca una campagna o un comando…"
            }
            className="h-14 flex-1 bg-transparent text-[15px] text-text outline-none placeholder:text-text-muted/70"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
          />
          <kbd className="hidden rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-text-muted sm:block">
            ESC
          </kbd>
        </div>

        <div ref={listRef} id="command-list" role="listbox" className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-text-muted">
              Nessun risultato per “{query}”.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.name} className="mb-1">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  {group.name}
                </p>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const selected = item.index === active;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-index={item.index}
                      onMouseMove={() => setActive(item.index)}
                      onClick={() => go(item)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                        selected ? "bg-accent-soft text-text" : "text-text",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-colors",
                          selected
                            ? "bg-accent text-on-accent ring-transparent"
                            : "bg-surface-2 text-text-muted ring-border",
                        )}
                      >
                        <Icon size={16} />
                      </span>
                      <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                      {item.hint ? (
                        <span className="shrink-0 truncate text-xs text-text-muted">{item.hint}</span>
                      ) : null}
                      <CornerDownLeft
                        size={14}
                        className={cn("shrink-0 text-text-muted", selected ? "opacity-100" : "opacity-0")}
                      />
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-border bg-surface-2/50 px-4 py-2 text-[11px] text-text-muted">
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-border bg-surface px-1 font-mono">↑</kbd>
            <kbd className="rounded border border-border bg-surface px-1 font-mono">↓</kbd>
            naviga
          </span>
          <span className="flex items-center gap-1">
            <kbd className="rounded border border-border bg-surface px-1 font-mono">↵</kbd>
            apri
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
