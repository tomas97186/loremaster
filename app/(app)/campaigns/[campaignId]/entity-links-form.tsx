"use client";

import { useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/card";
import { HoverPreview } from "@/components/ui/hover-preview";
import { AutosaveIndicator } from "@/components/ui/autosave-indicator";
import { useAutosave } from "@/lib/hooks/use-autosave";

/** Testo confrontabile: minuscolo e senza accenti ("Città" trova anche "citta"). */
const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

const searchText = (item: { name: string; sub?: string | null }) =>
  normalize([item.name, item.sub].filter(Boolean).join(" "));

/*
 * Ricerca: i nodi filtrabili sono marcati con data-node ("item" = riga,
 * "folder" = luogo, "group" = contenitore). Il filtro lavora sul DOM esistente
 * invece di rendere un elenco a parte, così ogni casella resta unica nel form
 * (il salvataggio legge tutte le caselle) e le selezioni non si perdono.
 */
function directNodes(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-node]")).filter(
    (el) => el.parentElement?.closest("[data-node], form") === root,
  );
}

function filterNode(el: HTMLElement, query: string, forceShow: boolean): boolean {
  const kind = el.dataset.node;
  const selfMatch = kind !== "group" && (el.dataset.text ?? "").includes(query);
  if (kind === "item") {
    el.hidden = !(forceShow || selfMatch);
    return !el.hidden;
  }
  // Un luogo che corrisponde mostra tutto il suo contenuto.
  let anyChild = false;
  for (const child of directNodes(el)) {
    anyChild = filterNode(child, query, forceShow || selfMatch) || anyChild;
  }
  const visible = forceShow || selfMatch || anyChild;
  el.hidden = !visible;
  if (anyChild && el instanceof HTMLDetailsElement) el.open = true;
  return visible;
}

/** Applica la ricerca al form; restituisce quanti elementi restano visibili (-1 senza ricerca). */
function applySearch(form: HTMLFormElement, rawQuery: string) {
  const query = normalize(rawQuery.trim());
  const nodes = Array.from(form.querySelectorAll<HTMLElement>("[data-node]"));

  if (!query) {
    // Ripristina lo stato di apertura che c'era prima della ricerca.
    for (const el of nodes) {
      el.hidden = false;
      if (el instanceof HTMLDetailsElement && el.dataset.wasOpen !== undefined) {
        el.open = el.dataset.wasOpen === "1";
        delete el.dataset.wasOpen;
      }
    }
    return -1;
  }

  for (const el of nodes) {
    if (el instanceof HTMLDetailsElement && el.dataset.wasOpen === undefined) {
      el.dataset.wasOpen = el.open ? "1" : "0";
    }
  }
  for (const root of directNodes(form)) filterNode(root, query, false);
  return nodes.filter((el) => el.dataset.node !== "group" && !el.closest("[hidden]")).length;
}

export interface PickableItem {
  id: string;
  name: string;
  sub?: string | null;
  description?: string | null;
}

/** Un tipo di entità (NPC, Quest, Oggetti, ...) raggruppato dentro un luogo. */
export interface LocationGroupDef {
  key: string;
  label: string;
  items: PickableItem[];
}

export interface LocationFolder {
  location: PickableItem;
  /** Se true il luogo stesso è selezionabile (checkbox `link_location`); altrimenti è solo un contenitore per raggruppare. */
  selectable: boolean;
  selected: boolean;
  groups: LocationGroupDef[];
  children: LocationFolder[];
}

export interface FlatGroup {
  key: string;
  label: string;
  items: PickableItem[];
  selected: string[];
}

function EntityRow({
  fieldKey,
  item,
  checked,
}: {
  fieldKey: string;
  item: PickableItem;
  checked: boolean;
}) {
  return (
    <HoverPreview text={item.description}>
      <label className="flex w-full items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent-strong">
        <input
          type="checkbox"
          name={`link_${fieldKey}`}
          value={item.id}
          defaultChecked={checked}
          className="accent-[var(--color-accent)]"
        />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        {item.sub ? <span className="shrink-0 text-xs text-text-muted">{item.sub}</span> : null}
      </label>
    </HoverPreview>
  );
}

/** Sotto-gruppo espandibile per un singolo tipo di entità dentro un luogo. */
function TypeGroup({
  groupKey,
  label,
  items,
  selectedIds,
}: {
  groupKey: string;
  label: string;
  items: PickableItem[];
  selectedIds: string[];
}) {
  if (items.length === 0) return null;
  const selectedCount = items.filter((i) => selectedIds.includes(i.id)).length;

  return (
    <details open={selectedCount > 0} data-node="group" className="group rounded-md border border-border">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-1.5 text-sm hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={12}
          className="shrink-0 text-text-muted transition-transform group-open:rotate-90"
        />
        <span className="font-medium text-text">{label}</span>
        <span className="text-xs text-text-muted">({items.length})</span>
        {selectedCount > 0 ? (
          <Badge tone="accent" className="ml-auto normal-case">
            {selectedCount} selezionat{selectedCount === 1 ? "o" : "i"}
          </Badge>
        ) : null}
      </summary>
      <ul className="space-y-1.5 border-t border-border p-2">
        {items.map((item) => (
          <li key={item.id} data-node="item" data-text={searchText(item)}>
            <EntityRow fieldKey={groupKey} item={item} checked={selectedIds.includes(item.id)} />
          </li>
        ))}
      </ul>
    </details>
  );
}

function folderHasSelectionDeep(folder: LocationFolder, selectedIds: Record<string, string[]>): boolean {
  return (
    folder.selected ||
    folder.groups.some((g) => g.items.some((i) => (selectedIds[g.key] ?? []).includes(i.id))) ||
    folder.children.some((c) => folderHasSelectionDeep(c, selectedIds))
  );
}

function LocationNode({
  folder,
  selectedIds,
}: {
  folder: LocationFolder;
  selectedIds: Record<string, string[]>;
}) {
  const hasContent =
    folder.groups.some((g) => g.items.length > 0) || folder.children.length > 0;

  return (
    <details
      open={folderHasSelectionDeep(folder, selectedIds)}
      data-node="folder"
      data-text={searchText(folder.location)}
      className="group rounded-lg border border-border"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2 py-1.5 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          size={14}
          className="shrink-0 text-text-muted transition-transform group-open:rotate-90"
        />
        <HoverPreview text={folder.location.description}>
          {folder.selectable ? (
            <label
              className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent-strong"
              onClick={(e) => e.stopPropagation()}
            >
              <input
                type="checkbox"
                name="link_location"
                value={folder.location.id}
                defaultChecked={folder.selected}
                className="accent-[var(--color-accent)]"
              />
              {folder.location.name}
            </label>
          ) : (
            <span className="text-sm font-medium text-text">{folder.location.name}</span>
          )}
        </HoverPreview>
        {folder.location.sub ? (
          <Badge tone="neutral" className="normal-case">
            {folder.location.sub}
          </Badge>
        ) : null}
      </summary>
      {hasContent ? (
        <div className="ml-4 space-y-1.5 border-l border-border py-2 pl-3">
          {folder.children.map((child) => (
            <LocationNode key={child.location.id} folder={child} selectedIds={selectedIds} />
          ))}
          {folder.groups.map((g) => (
            <TypeGroup
              key={g.key}
              groupKey={g.key}
              label={g.label}
              items={g.items}
              selectedIds={selectedIds[g.key] ?? []}
            />
          ))}
        </div>
      ) : null}
    </details>
  );
}

export function EntityLinksForm({
  title = "Elementi collegati",
  description,
  action,
  locationFolders,
  unassignedGroups,
  flatGroups,
  selectedIds,
  onFieldChange,
  bare,
}: {
  title?: string;
  /** Senza cornice né titolo, per l'uso dentro un modale. */
  bare?: boolean;
  description: string;
  action: (formData: FormData) => Promise<void>;
  locationFolders: LocationFolder[];
  unassignedGroups: LocationGroupDef[];
  flatGroups: FlatGroup[];
  selectedIds: Record<string, string[]>;
  onFieldChange?: (form: HTMLFormElement, input: HTMLInputElement, save: () => void) => void;
}) {
  const unassignedHasContent = unassignedGroups.some((g) => g.items.length > 0);
  const unassignedHasSelection = unassignedGroups.some((g) =>
    g.items.some((i) => (selectedIds[g.key] ?? []).includes(i.id)),
  );

  const visibleFlatGroups = flatGroups.filter((g) => g.items.length > 0);

  const hasAnything =
    locationFolders.length > 0 || unassignedHasContent || visibleFlatGroups.length > 0;

  const formRef = useRef<HTMLFormElement>(null);
  const { status, saveNow } = useAutosave(action);
  const [query, setQuery] = useState("");
  const [noResults, setNoResults] = useState(false);

  function search(value: string) {
    setQuery(value);
    if (!formRef.current) return;
    setNoResults(applySearch(formRef.current, value) === 0);
  }

  function handleChange(e: React.ChangeEvent<HTMLFormElement>) {
    const form = formRef.current;
    if (!form) return;
    // Il campo di ricerca non fa parte dei dati da salvare.
    if (e.target instanceof HTMLInputElement && e.target.type === "search") return;
    saveNow(new FormData(form));

    const target = e.target;
    if (onFieldChange && target instanceof HTMLInputElement) {
      onFieldChange(form, target, () => saveNow(new FormData(form)));
    }
  }

  return (
    <form
      ref={formRef}
      onChange={handleChange}
      onSubmit={(e) => e.preventDefault()}
      className={bare ? undefined : "rounded-xl border border-border bg-surface p-5"}
    >
      {bare ? (
        <div className="mb-4 flex items-start justify-between gap-3">
          <p className="text-sm text-text-muted">{description}</p>
          <AutosaveIndicator status={status} className="shrink-0" />
        </div>
      ) : (
        <>
          <div className="mb-1 flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-semibold text-text">{title}</h3>
            <AutosaveIndicator status={status} />
          </div>
          <p className="mb-4 text-sm text-text-muted">{description}</p>
        </>
      )}

      {hasAnything ? (
        <div className={bare ? "sticky -top-6 z-10 -mx-1 mb-4 bg-surface px-1 py-2" : "mb-4"}>
          <div className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
                if (e.key === "Escape" && query) {
                  // Il primo Esc svuota la ricerca, solo il successivo chiude il modale.
                  e.preventDefault();
                  e.nativeEvent.stopImmediatePropagation();
                  search("");
                }
              }}
              placeholder="Cerca per nome, ruolo o tipo…"
              aria-label="Cerca tra gli elementi"
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-border bg-surface-2/50 pl-9 pr-9 text-sm text-text outline-none transition placeholder:text-text-muted/70 focus:border-accent/50 focus:bg-surface focus:ring-4 focus:ring-accent/10 [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                onClick={() => search("")}
                aria-label="Cancella ricerca"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-text-muted hover:bg-surface-2 hover:text-text"
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {hasAnything && noResults ? (
        <p className="py-6 text-center text-sm text-text-muted">
          Nessun elemento corrisponde a “{query}”.
        </p>
      ) : null}

      {hasAnything ? (
        <div className="space-y-4">
          {locationFolders.length > 0 ? (
            <div data-node="group">
              <p className="mb-2 font-mono text-[11px] uppercase tracking-wide text-text-muted">
                Luoghi
              </p>
              <div className="space-y-1">
                {locationFolders.map((folder) => (
                  <LocationNode key={folder.location.id} folder={folder} selectedIds={selectedIds} />
                ))}
              </div>
            </div>
          ) : null}

          {unassignedHasContent ? (
            <details open={unassignedHasSelection} data-node="group" className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-mono text-[11px] uppercase tracking-wide text-text-muted hover:text-text [&::-webkit-details-marker]:hidden">
                <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
                Senza luogo
              </summary>
              <div className="mt-2 ml-4 space-y-1.5 border-l border-border py-1 pl-3">
                {unassignedGroups.map((g) => (
                  <TypeGroup
                    key={g.key}
                    groupKey={g.key}
                    label={g.label}
                    items={g.items}
                    selectedIds={selectedIds[g.key] ?? []}
                  />
                ))}
              </div>
            </details>
          ) : null}

          {visibleFlatGroups.map((group) => (
            <div key={group.key} data-node="group">
              <p className="mb-2 font-mono text-[11px] uppercase tracking-wide text-text-muted">
                {group.label}
              </p>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li key={item.id} data-node="item" data-text={searchText(item)}>
                    <EntityRow fieldKey={group.key} item={item} checked={group.selected.includes(item.id)} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-text-muted">
          Aggiungi prima qualche elemento alla campagna per poterlo collegare qui.
        </p>
      )}
    </form>
  );
}
