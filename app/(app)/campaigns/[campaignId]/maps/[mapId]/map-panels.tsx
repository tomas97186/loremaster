"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Braces, Eye, EyeOff, Loader2, Plus, Smartphone, Swords, Trash2, Upload } from "lucide-react";
import type { DmCombatState } from "@/lib/combat/types";
import { CombatPanel, type EncounterOption } from "./combat-panel";
import type { Character, DoorState, GameMap, Location, MapToken, MapWall, WallKind } from "@/lib/db/types";
import { CONDITIONS, HP_STATUS_LABEL, crFromNumber, hpStatus, statblockSubtitle, type Condition } from "@/lib/rules/dnd5e";
import type { PartyHp } from "@/lib/live/state";
import { StatblockView } from "@/components/statblock/statblock-view";
import { useDmRoller } from "@/components/statblock/dm-roller";
import { snapTokenCenter, type Point } from "@/lib/maps/geometry";
import { MapImportError, parseFoundryScene, scaleScene, type ImportedScene } from "@/lib/maps/import-foundry";
import { WALL_COLORS } from "@/lib/maps/render";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { ConfirmModalButton } from "@/components/ui/confirm-modal-button";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  changeTokenHp,
  createMapToken,
  createStatTokens,
  deleteMap,
  deleteMapToken,
  getTokenStats,
  resetTokenHp,
  type MapSettingsPatch,
  type TokenPatch,
} from "../actions";
import type { Selection } from "./map-canvas";
import { effectiveScale, formatDistance, formatNumber, UNIT_LABELS, type MapScale } from "@/lib/maps/scale";
import type { AreaTarget, DmAreaDraft } from "./area-panel";

const WALL_KIND_LABELS: Record<WallKind, string> = {
  wall: "Muro",
  door: "Porta",
  secret: "Porta segreta",
  window: "Finestra",
  invisible: "Muro invisibile",
};

const DOOR_STATE_LABELS: Record<DoorState, string> = {
  closed: "Chiusa",
  open: "Aperta",
  locked: "Bloccata",
};

type Tab = "map" | "walls" | "tokens" | "combat";

interface PanelsProps {
  campaignId: string;
  map: GameMap;
  walls: MapWall[];
  tokens: MapToken[];
  characters: Pick<Character, "id" | "name" | "image_url">[];
  npcs: NpcOption[];
  monsters: MonsterOption[];
  srd: SrdOption[];
  party: Record<string, PartyHp>;
  locations: Pick<Location, "id" | "name">[];
  selection: Selection;
  setSelection: (s: Selection) => void;
  viewerIds: Set<string>;
  toggleViewer: (id: string) => void;
  playerCharacterIds: Set<string>;
  campaignScale: MapScale;
  updateSettings: (patch: MapSettingsPatch, immediate?: boolean) => void;
  commitWalls: (next: MapWall[], before: MapWall[]) => void;
  setTokens: React.Dispatch<React.SetStateAction<MapToken[]>>;
  patchToken: (id: string, patch: TokenPatch, delay?: number) => void;
  viewCenter: () => Point;
  fitView: () => void;
  combat: DmCombatState | null;
  encounters: EncounterOption[];
  areaDraft: DmAreaDraft | null;
  setAreaDraft: (d: DmAreaDraft | null) => void;
  areaTargets: AreaTarget[] | null;
}

export function MapPanels(props: PanelsProps) {
  const [tab, setTab] = useState<Tab>("map");
  // La selezione sulla mappa porta in primo piano la scheda pertinente.
  const [lastSel, setLastSel] = useState<Selection>(null);
  if (props.selection !== lastSel) {
    setLastSel(props.selection);
    if (props.selection?.type === "wall") setTab("walls");
    // Durante il combattimento la selezione di un token resta nel tracker.
    if (props.selection?.type === "token" && tab !== "combat") setTab("tokens");
  }
  const inCombat = props.combat?.combat != null;
  // Un attacco o un'area nuovi da confermare portano in primo piano lo Scontro.
  const pendingAttacks = (props.combat?.attacks.length ?? 0) + (props.combat?.areas.length ?? 0);
  const [lastPending, setLastPending] = useState(pendingAttacks);
  if (pendingAttacks !== lastPending) {
    setLastPending(pendingAttacks);
    if (pendingAttacks > lastPending) setTab("combat");
  }

  return (
    <div className="p-4">
      <div role="tablist" className="mb-4 grid grid-cols-4 gap-1 rounded-xl border border-border bg-surface-2/70 p-1 text-[13px]">
        {(
          [
            ["map", "Mappa"],
            ["walls", `Muri (${props.walls.length})`],
            ["tokens", `Token (${props.tokens.length})`],
            ["combat", "Scontro"],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "truncate rounded-lg px-2 py-1.5 font-medium transition-all",
              tab === id ? "bg-surface text-text shadow-card ring-1 ring-border" : "text-text-muted hover:text-text",
            )}
          >
            {id === "combat" ? (
              <span className="inline-flex items-center gap-1">
                <Swords size={13} />
                {label}
                {pendingAttacks ? (
                  <span
                    className="inline-flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white"
                    aria-label={`${pendingAttacks} attacchi da confermare`}
                  >
                    {pendingAttacks}
                  </span>
                ) : inCombat ? (
                  <span className="size-1.5 rounded-full bg-success" aria-label="in corso" />
                ) : null}
              </span>
            ) : (
              label
            )}
          </button>
        ))}
      </div>
      {tab === "map" ? <MapTab {...props} /> : null}
      {tab === "walls" ? <WallsTab {...props} /> : null}
      {tab === "tokens" ? <TokensTab {...props} /> : null}
      {tab === "combat" ? (
        <CombatPanel
          campaignId={props.campaignId}
          mapId={props.map.id}
          tokens={props.tokens}
          state={props.combat}
          encounters={props.encounters}
          selectedTokenId={props.selection?.type === "token" ? props.selection.id : null}
          onSelectToken={(id) => props.setSelection({ type: "token", id })}
          setTokens={props.setTokens}
          viewCenter={props.viewCenter}
          areaDraft={props.areaDraft}
          setAreaDraft={props.setAreaDraft}
          areaTargets={props.areaTargets}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// componenti di supporto
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5 border-b border-border pb-5 last:mb-0 last:border-0 last:pb-0">
      <h2 className="mb-3 font-display text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <Label htmlFor={htmlFor} className="text-xs">
        {label}
      </Label>
      {children}
    </div>
  );
}

/** Campo numerico che accetta stati intermedi (es. "1.") e notifica solo valori validi. */
function NumberInput({
  id,
  value,
  onChange,
  step = 1,
  min,
  allowEmpty,
  placeholder,
}: {
  id?: string;
  value: number | null;
  onChange: (v: number | null) => void;
  step?: number;
  min?: number;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState(value == null ? "" : String(value));
  const [lastValue, setLastValue] = useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    if (value == null ? text !== "" : Number(text) !== value) setText(value == null ? "" : String(value));
  }
  return (
    <Input
      id={id}
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      value={text}
      placeholder={placeholder}
      className="min-h-9 py-1.5"
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value === "") {
          if (allowEmpty) onChange(null);
          return;
        }
        const n = Number(e.target.value);
        if (Number.isFinite(n) && (min === undefined || n >= min)) onChange(n);
      }}
    />
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="mb-3 flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 accent-[var(--color-accent)]"
      />
      <span>
        <span className="block text-sm text-text">{label}</span>
        {hint ? <span className="block text-xs text-text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

async function uploadFile(file: File, kind?: "map"): Promise<string> {
  const body = new FormData();
  body.set("file", file);
  if (kind) body.set("kind", kind);
  const res = await fetch("/api/upload", { method: "POST", body });
  const json = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !json.url) throw new Error(json.error ?? "Caricamento non riuscito.");
  return json.url;
}

function loadImageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Impossibile leggere l'immagine."));
    img.src = url;
  });
}

// ---------------------------------------------------------------------------
// scheda Mappa
// ---------------------------------------------------------------------------

function MapTab({ campaignId, map, walls, locations, updateSettings, commitWalls, fitView, campaignScale }: PanelsProps) {
  const scale = effectiveScale(map, campaignScale);
  const inherits = map.grid_distance == null;
  const imageRef = useRef<HTMLInputElement>(null);
  const jsonRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<ImportedScene | null>(null);

  async function onImage(file: File) {
    setError(null);
    setUploading(true);
    try {
      const url = await uploadFile(file, "map");
      const { width, height } = await loadImageSize(url);
      updateSettings({ image_url: url, width, height }, true);
      fitView();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Caricamento non riuscito.");
    } finally {
      setUploading(false);
      if (imageRef.current) imageRef.current.value = "";
    }
  }

  async function onJson(file: File) {
    setError(null);
    try {
      setImported(parseFoundryScene(await file.text()));
    } catch (err) {
      setError(err instanceof MapImportError ? err.message : "Impossibile leggere il file.");
    } finally {
      if (jsonRef.current) jsonRef.current.value = "";
    }
  }

  return (
    <div>
      <Section title="Generale">
        <Row label="Nome" htmlFor="map-name">
          <Input
            id="map-name"
            className="min-h-9 py-1.5"
            defaultValue={map.name}
            onChange={(e) => e.target.value.trim() && updateSettings({ name: e.target.value })}
          />
        </Row>
        <Row label="Luogo collegato" htmlFor="map-location">
          <Select
            id="map-location"
            className="min-h-9 py-1.5"
            value={map.location_id ?? ""}
            onChange={(e) => updateSettings({ location_id: e.target.value || null }, true)}
          >
            <option value="">— Nessuno —</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Row>
      </Section>

      <Section title="Immagine">
        <div className="flex gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={uploading} onClick={() => imageRef.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
            {map.image_url ? "Sostituisci" : "Carica immagine"}
          </Button>
          {map.image_url ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => updateSettings({ image_url: null }, true)}>
              Rimuovi
            </Button>
          ) : null}
        </div>
        <input
          ref={imageRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onImage(f);
          }}
        />
        <p className="mt-2 text-xs text-text-muted">Fino a 50 MB. Le dimensioni della scena si adattano all&apos;immagine.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Row label="Larghezza (px)">
            <NumberInput value={map.width} min={100} onChange={(v) => v && updateSettings({ width: Math.round(v) })} />
          </Row>
          <Row label="Altezza (px)">
            <NumberInput value={map.height} min={100} onChange={(v) => v && updateSettings({ height: Math.round(v) })} />
          </Row>
        </div>
      </Section>

      <Section title="Griglia">
        <Toggle checked={map.grid_visible} onChange={(v) => updateSettings({ grid_visible: v })} label="Mostra griglia" />
        <Row label="Dimensione cella (px)">
          <div className="flex gap-1">
            <Button type="button" variant="secondary" size="sm" onClick={() => updateSettings({ grid_size: Math.max(10, +(map.grid_size - 0.5).toFixed(2)) })}>
              −
            </Button>
            <NumberInput value={map.grid_size} step={0.5} min={10} onChange={(v) => v && v >= 10 && updateSettings({ grid_size: v })} />
            <Button type="button" variant="secondary" size="sm" onClick={() => updateSettings({ grid_size: +(map.grid_size + 0.5).toFixed(2) })}>
              +
            </Button>
          </div>
        </Row>
        <div className="grid grid-cols-2 gap-2">
          <Row label="Scostamento X">
            <NumberInput value={map.grid_offset_x} onChange={(v) => updateSettings({ grid_offset_x: v ?? 0 })} />
          </Row>
          <Row label="Scostamento Y">
            <NumberInput value={map.grid_offset_y} onChange={(v) => updateSettings({ grid_offset_y: v ?? 0 })} />
          </Row>
          <Row label="Colore">
            <input
              type="color"
              value={map.grid_color}
              onChange={(e) => updateSettings({ grid_color: e.target.value })}
              className="h-9 w-full cursor-pointer rounded-lg border border-border bg-surface"
            />
          </Row>
          <Row label={`Opacità ${Math.round(map.grid_alpha * 100)}%`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={map.grid_alpha}
              onChange={(e) => updateSettings({ grid_alpha: Number(e.target.value) })}
              className="h-9 w-full accent-[var(--color-accent)]"
            />
          </Row>
        </div>
        <p className="text-xs text-text-muted">
          {Math.round(map.width / map.grid_size)}×{Math.round(map.height / map.grid_size)} caselle
        </p>
      </Section>

      <Section title="Scala">
        <Toggle
          checked={inherits}
          onChange={(v) =>
            updateSettings(
              v
                ? { grid_distance: null, grid_units: null }
                : { grid_distance: campaignScale.distance, grid_units: campaignScale.units },
              true,
            )
          }
          label="Usa la scala della campagna"
          hint={`1 casella = ${formatDistance(campaignScale.distance, campaignScale.units)} (si cambia nelle impostazioni della campagna).`}
        />
        {!inherits ? (
          <div className="grid grid-cols-2 gap-2">
            <Row label="1 casella =">
              <NumberInput
                value={map.grid_distance}
                step={0.5}
                min={0.1}
                onChange={(v) => v && v > 0 && updateSettings({ grid_distance: v })}
              />
            </Row>
            <Row label="Unità">
              <Select
                className="min-h-9 py-1.5"
                value={scale.units}
                onChange={(e) => updateSettings({ grid_units: e.target.value === "ft" ? "ft" : "m" }, true)}
              >
                <option value="m">{UNIT_LABELS.m}</option>
                <option value="ft">{UNIT_LABELS.ft}</option>
              </Select>
            </Row>
          </div>
        ) : null}
        <p className="text-xs text-text-muted">
          I giocatori toccando una casella vedono la distanza dalla loro pedina in {UNIT_LABELS[scale.units]}.
        </p>
      </Section>

      <Section title="Illuminazione">
        <Toggle
          checked={map.global_light}
          onChange={(v) => updateSettings({ global_light: v })}
          label="Luce globale"
          hint="Se disattivata, i token vedono solo entro la loro scurovisione."
        />
      </Section>

      <Section title="Importa muri">
        <Button type="button" variant="secondary" size="sm" onClick={() => jsonRef.current?.click()}>
          <Braces />
          Importa JSON
        </Button>
        <input
          ref={jsonRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void onJson(f);
          }}
        />
        <p className="mt-2 text-xs text-text-muted">
          Formato scena Foundry VTT (muri, porte, finestre e griglia), ad es. esportato da Dungeondraft.
        </p>
      </Section>

      {error ? <p className="mb-4 text-sm text-danger">{error}</p> : null}

      <Section title="Zona pericolosa">
        <form action={deleteMap.bind(null, campaignId, map.id)}>
          <ConfirmModalButton
            confirmMessage={`Eliminare la mappa "${map.name}" con tutti i suoi muri e token?`}
            className={buttonClass({ variant: "danger", size: "sm" })}
          >
            <Trash2 />
            Elimina mappa
          </ConfirmModalButton>
        </form>
      </Section>

      {imported ? (
        <ImportModal
          scene={imported}
          map={map}
          walls={walls}
          onClose={() => setImported(null)}
          onApply={(scene, replace, applyGrid) => {
            const next = replace ? scene.walls : [...walls, ...scene.walls];
            commitWalls(next, walls);
            const patch: MapSettingsPatch = {};
            if (applyGrid) {
              if (scene.gridSize) patch.grid_size = scene.gridSize;
              patch.grid_offset_x = scene.gridOffsetX;
              patch.grid_offset_y = scene.gridOffsetY;
            }
            if (!map.image_url && scene.width && scene.height) {
              patch.width = scene.width;
              patch.height = scene.height;
            }
            if (scene.globalLight !== null) patch.global_light = scene.globalLight;
            updateSettings(patch, true);
            setImported(null);
            fitView();
          }}
        />
      ) : null}
    </div>
  );
}

function ImportModal({
  scene,
  map,
  walls,
  onClose,
  onApply,
}: {
  scene: ImportedScene;
  map: GameMap;
  walls: MapWall[];
  onClose: () => void;
  onApply: (scene: ImportedScene, replace: boolean, applyGrid: boolean) => void;
}) {
  const [replace, setReplace] = useState(true);
  const [applyGrid, setApplyGrid] = useState(true);

  // Se l'immagine caricata ha risoluzione diversa da quella della scena esportata,
  // scaliamo coordinate e griglia (es. export a 150 px/cella, immagine a 100 px/cella).
  const factor = map.image_url && scene.width ? map.width / scene.width : 1;
  const aspectMismatch =
    map.image_url && scene.width && scene.height
      ? Math.abs(map.width / map.height - scene.width / scene.height) > 0.01
      : false;
  const scaled = scaleScene(scene, factor);
  const s = scene.stats;

  return (
    <Modal open onClose={onClose} title={<h2 className="font-display text-lg font-semibold">Importa muri</h2>}>
      <ul className="mb-4 grid grid-cols-2 gap-2 text-sm">
        {(
          [
            ["Muri", s.walls, WALL_COLORS.wall],
            ["Porte", s.doors, WALL_COLORS.door],
            ["Porte segrete", s.secretDoors, WALL_COLORS.secret],
            ["Finestre", s.windows, WALL_COLORS.window],
          ] as const
        ).map(([label, n, color]) => (
          <li key={label} className="flex items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2">
            <span className="size-2.5 rounded-full ring-1 ring-black/30" style={{ background: color }} />
            <span className="text-text-muted">{label}</span>
            <span className="ml-auto font-semibold text-text">{n}</span>
          </li>
        ))}
      </ul>
      <div className="mb-4 space-y-1 text-xs text-text-muted">
        {scene.width && scene.height ? (
          <p>
            Scena: {scene.width}×{scene.height} px
            {scene.gridSize ? ` · griglia ${scene.gridSize} px` : ""}
          </p>
        ) : null}
        {scene.gridDistance ? (
          <p>
            Il file indica {scene.gridDistance} {scene.gridUnits ?? ""} per casella: la distanza resta quella
            della scala della mappa/campagna.
          </p>
        ) : null}
        {factor !== 1 ? (
          <p className="text-gold">
            L&apos;immagine della mappa è {map.width}×{map.height} px: coordinate e griglia verranno scalate ×
            {factor.toFixed(3)}.
          </p>
        ) : null}
        {aspectMismatch ? (
          <p className="text-danger">
            Attenzione: le proporzioni dell&apos;immagine non corrispondono a quelle della scena esportata.
          </p>
        ) : null}
        {s.lights ? <p>{s.lights} luci presenti nel file: per ora vengono ignorate.</p> : null}
        {s.skipped ? <p>{s.skipped} segmenti ignorati (non bloccano né vista né movimento).</p> : null}
      </div>
      {walls.length > 0 ? (
        <Toggle
          checked={replace}
          onChange={setReplace}
          label={`Sostituisci i ${walls.length} muri esistenti`}
          hint="Se disattivato, i nuovi muri vengono aggiunti a quelli presenti."
        />
      ) : null}
      <Toggle checked={applyGrid} onChange={setApplyGrid} label="Applica le impostazioni della griglia del file" />
      <div className="mt-4 flex justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Annulla
        </Button>
        <Button type="button" size="sm" onClick={() => onApply(scaled, replace || walls.length === 0, applyGrid)}>
          Importa
        </Button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// scheda Muri
// ---------------------------------------------------------------------------

function WallsTab({ walls, selection, setSelection, commitWalls }: PanelsProps) {
  const selected = selection?.type === "wall" ? walls.find((w) => w.id === selection.id) : undefined;
  const counts = walls.reduce<Record<WallKind, number>>(
    (acc, w) => ({ ...acc, [w.kind]: acc[w.kind] + 1 }),
    { wall: 0, door: 0, secret: 0, window: 0, invisible: 0 },
  );

  const update = (patch: Partial<MapWall>) => {
    if (!selected) return;
    const next = walls.map((w) => {
      if (w.id !== selected.id) return w;
      const merged = { ...w, ...patch };
      const isDoorKind = merged.kind === "door" || merged.kind === "secret";
      if (isDoorKind && !merged.doorState) merged.doorState = "closed";
      if (!isDoorKind) delete merged.doorState;
      return merged;
    });
    commitWalls(next, walls);
  };

  return (
    <div>
      <Section title="Selezionato">
        {selected ? (
          <>
            <Row label="Tipo" htmlFor="wall-kind">
              <Select
                id="wall-kind"
                className="min-h-9 py-1.5"
                value={selected.kind}
                onChange={(e) => update({ kind: e.target.value as WallKind })}
              >
                {Object.entries(WALL_KIND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Row>
            {selected.kind === "door" || selected.kind === "secret" ? (
              <Row label="Stato porta" htmlFor="door-state">
                <Select
                  id="door-state"
                  className="min-h-9 py-1.5"
                  value={selected.doorState ?? "closed"}
                  onChange={(e) => update({ doorState: e.target.value as DoorState })}
                >
                  {Object.entries(DOOR_STATE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Row>
            ) : null}
            <p className="mb-3 text-xs text-text-muted">
              Trascina i punti gialli per spostare gli estremi (i vertici collegati si muovono insieme).
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                commitWalls(
                  walls.filter((w) => w.id !== selected.id),
                  walls,
                );
                setSelection(null);
              }}
            >
              <Trash2 />
              Elimina (Canc)
            </Button>
          </>
        ) : (
          <p className="text-sm text-text-muted">Clicca un muro sulla mappa (strumento Seleziona) per modificarlo.</p>
        )}
      </Section>

      <Section title="Riepilogo">
        <ul className="space-y-1.5 text-sm">
          {(Object.keys(WALL_KIND_LABELS) as WallKind[]).map((k) => (
            <li key={k} className="flex items-center gap-2">
              <span className="size-2.5 rounded-full ring-1 ring-black/30" style={{ background: WALL_COLORS[k] }} />
              <span className="text-text-muted">{WALL_KIND_LABELS[k]}</span>
              <span className="ml-auto font-medium text-text">{counts[k]}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Come disegnare">
        <ul className="list-disc space-y-1 pl-4 text-xs text-text-muted">
          <li>Scegli uno strumento a sinistra (W muro, D porta, S porta segreta, F finestra, I invisibile).</li>
          <li>Clicca per piazzare i punti: i muri si concatenano. Esc, doppio clic o tasto destro per terminare.</li>
          <li>I punti si agganciano agli estremi esistenti e alla griglia; tieni premuto Shift per posizionarli liberamente.</li>
          <li>Le finestre bloccano il movimento ma non la vista; i muri invisibili solo il movimento.</li>
          <li>Ctrl+Z annulla l&apos;ultima modifica ai muri.</li>
        </ul>
      </Section>

      {walls.length > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-danger"
          onClick={() => {
            if (window.confirm(`Eliminare tutti i ${walls.length} muri? (Ctrl+Z per annullare)`)) {
              commitWalls([], walls);
              setSelection(null);
            }
          }}
        >
          <Trash2 />
          Elimina tutti i muri
        </Button>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// scheda Token
// ---------------------------------------------------------------------------

export interface NpcOption {
  id: string;
  name: string;
  image_url: string | null;
  /** Ha un blocco statistiche (proprio o da un modello). */
  hasStats: boolean;
}

export interface MonsterOption {
  id: string;
  name: string;
  cr: number;
  srdKey: string | null;
}

export interface SrdOption {
  key: string;
  name: string;
  cr: number;
}

function TokensTab({
  campaignId,
  map,
  tokens,
  characters,
  npcs,
  monsters,
  srd,
  party,
  selection,
  setSelection,
  viewerIds,
  toggleViewer,
  playerCharacterIds,
  setTokens,
  patchToken,
  viewCenter,
  campaignScale,
}: PanelsProps) {
  const scale = effectiveScale(map, campaignScale);
  const [source, setSource] = useState("");
  const [count, setCount] = useState(1);
  const [hpMode, setHpMode] = useState<"average" | "roll">("average");
  const [hiddenNew, setHiddenNew] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = selection?.type === "token" ? tokens.find((t) => t.id === selection.id) : undefined;

  const [type, sourceId] = source.split(":");
  const npc = type === "npc" ? npcs.find((n) => n.id === sourceId) : undefined;
  const withStats = type === "monster" || type === "srd" || !!npc?.hasStats;
  const imported = useMemo(() => new Set(monsters.map((m) => m.srdKey).filter(Boolean)), [monsters]);

  async function addToken() {
    setError(null);
    setBusy(true);
    try {
      if (type === "monster" || type === "srd" || (type === "npc" && npc?.hasStats)) {
        const created = await createStatTokens(campaignId, map.id, {
          source: type as "monster" | "srd" | "npc",
          id: sourceId,
          count: type === "npc" ? 1 : count,
          hpMode,
          center: viewCenter(),
          hidden: hiddenNew,
        });
        setTokens((ts) => [...ts, ...created]);
        if (created[0]) setSelection({ type: "token", id: created[0].id });
      } else {
        const entity =
          type === "character" ? characters.find((c) => c.id === sourceId) : type === "npc" ? npc : undefined;
        const center = snapTokenCenter(viewCenter(), 1, map);
        const token = await createMapToken(campaignId, map.id, {
          name: entity?.name ?? "Token",
          character_id: type === "character" ? sourceId : null,
          npc_id: type === "npc" ? sourceId : null,
          image_url: entity?.image_url ?? null,
          x: center.x,
          y: center.y,
          size: 1,
          vision_enabled: true,
          vision_range: null,
          darkvision_range: 0,
          hidden: type === "npc" ? hiddenNew : false,
        });
        setTokens((ts) => [...ts, token]);
        setSelection({ type: "token", id: token.id });
      }
      setSource("");
      setCount(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Creazione non riuscita.");
    } finally {
      setBusy(false);
    }
  }

  async function removeToken(id: string) {
    setTokens((ts) => ts.filter((t) => t.id !== id));
    setSelection(null);
    if (viewerIds.has(id)) toggleViewer(id);
    try {
      await deleteMapToken(campaignId, id);
    } catch {
      setError("Eliminazione non riuscita: ricarica la pagina.");
    }
  }

  const placed = new Set(tokens.map((t) => t.character_id ?? t.npc_id));

  return (
    <div>
      <Section title="Aggiungi token">
        <div className="flex gap-2">
          <Select className="min-h-9 py-1.5" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Token generico</option>
            {characters.length ? (
              <optgroup label="Personaggi">
                {characters.map((c) => (
                  <option key={c.id} value={`character:${c.id}`}>
                    {c.name}
                    {placed.has(c.id) ? " (già presente)" : ""}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {npcs.length ? (
              <optgroup label="NPC">
                {npcs.map((n) => (
                  <option key={n.id} value={`npc:${n.id}`}>
                    {n.name}
                    {n.hasStats ? " ⚔" : ""}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {monsters.length ? (
              <optgroup label="Bestiario">
                {monsters.map((m) => (
                  <option key={m.id} value={`monster:${m.id}`}>
                    {m.name} (GS {crFromNumber(m.cr)})
                  </option>
                ))}
              </optgroup>
            ) : null}
            <optgroup label="Catalogo SRD 5.2">
              {srd
                .filter((m) => !imported.has(m.key))
                .map((m) => (
                  <option key={m.key} value={`srd:${m.key}`}>
                    {m.name} (GS {crFromNumber(m.cr)})
                  </option>
                ))}
            </optgroup>
          </Select>
          <Button type="button" size="sm" className="h-9" disabled={busy} onClick={() => void addToken()}>
            {busy ? <Loader2 className="animate-spin" /> : <Plus />}
          </Button>
        </div>

        {withStats ? (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {type !== "npc" ? (
              <Row label="Quantità" htmlFor="token-count">
                <Select
                  id="token-count"
                  className="min-h-9 py-1.5"
                  value={String(count)}
                  onChange={(e) => setCount(Number(e.target.value))}
                >
                  {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </Select>
              </Row>
            ) : null}
            <Row label="Punti ferita" htmlFor="token-hp-mode">
              <Select
                id="token-hp-mode"
                className="min-h-9 py-1.5"
                value={hpMode}
                onChange={(e) => setHpMode(e.target.value as "average" | "roll")}
              >
                <option value="average">Valore medio</option>
                <option value="roll">Tirati (dadi vita)</option>
              </Select>
            </Row>
          </div>
        ) : null}
        {type === "npc" || withStats ? (
          <Toggle checked={hiddenNew} onChange={setHiddenNew} label="Nascosti ai giocatori" hint="Li riveli quando entrano in scena." />
        ) : null}
        <p className="mt-1 text-xs text-text-muted">
          I token compaiono al centro della vista. Dal catalogo SRD il mostro viene aggiunto anche al bestiario.
        </p>
        {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
      </Section>

      <Section title="Sulla mappa">
        {tokens.length === 0 ? (
          <p className="text-sm text-text-muted">Nessun token ancora.</p>
        ) : (
          <ul className="space-y-1">
            {tokens.map((t) => (
              <li key={t.id}>
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-2 py-1.5",
                    selected?.id === t.id ? "bg-accent-soft" : "hover:bg-surface-2",
                  )}
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left text-sm text-text"
                    onClick={() => setSelection({ type: "token", id: t.id })}
                  >
                    {t.name}
                    {t.character_id && playerCharacterIds.has(t.character_id) ? (
                      <Smartphone size={12} className="ml-1.5 inline text-accent" aria-label="Controllato da un giocatore" />
                    ) : null}
                    {t.hidden ? <span className="ml-1.5 text-xs text-text-muted">(nascosto)</span> : null}
                  </button>
                  <TokenHpBadge token={t} party={party} />
                  <button
                    type="button"
                    title={viewerIds.has(t.id) ? "Smetti di vedere come questo token" : "Vedi come questo token"}
                    disabled={!t.vision_enabled}
                    onClick={() => toggleViewer(t.id)}
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded-md disabled:opacity-30",
                      viewerIds.has(t.id) ? "bg-accent text-on-accent" : "text-text-muted hover:bg-surface-3 hover:text-text",
                    )}
                  >
                    {viewerIds.has(t.id) ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-text-muted">
          L&apos;occhio attiva la visione del token: puoi selezionarne più d&apos;uno per la visione di gruppo.
        </p>
      </Section>

      {selected ? (
        <>
          {selected.character_id ? (
            <PartyTokenInfo key={`pc-${selected.id}`} campaignId={campaignId} token={selected} party={party} />
          ) : selected.monster_id || selected.npc_id ? (
            <TokenStats
              key={`stats-${selected.id}`}
              campaignId={campaignId}
              token={selected}
              scale={scale}
              setTokens={setTokens}
              patchToken={patchToken}
            />
          ) : null}
          <TokenDetails
            key={selected.id}
            token={selected}
            map={map}
            scale={scale}
            patchToken={patchToken}
            onDelete={() => void removeToken(selected.id)}
          />
        </>
      ) : null}
    </div>
  );
}

function TokenHpBadge({ token, party }: { token: MapToken; party: Record<string, PartyHp> }) {
  let current: number;
  let max: number;
  if (token.character_id) {
    const ch = party[token.character_id];
    if (!ch) return null;
    current = ch.hp_current;
    max = ch.hp_max;
  } else {
    if (token.hp_max == null) return null;
    max = token.hp_max;
    current = token.hp_current ?? max;
  }
  const status = hpStatus({ current, max });
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1.5 text-[11px] font-semibold tabular-nums",
        status === "down" ? "bg-surface-3 text-text-muted line-through" : status === "bloodied" ? "bg-danger/15 text-danger" : status === "wounded" ? "bg-gold/15 text-gold" : "bg-success/12 text-success",
      )}
      title={HP_STATUS_LABEL[status]}
    >
      {current}/{max}
    </span>
  );
}

/** PG: i PF stanno sulla scheda (si modificano lì o dal telefono del giocatore). */
function PartyTokenInfo({ campaignId, token, party }: { campaignId: string; token: MapToken; party: Record<string, PartyHp> }) {
  const ch = token.character_id ? party[token.character_id] : undefined;
  return (
    <Section title="Personaggio">
      {ch ? (
        <p className="mb-2 text-sm">
          PF <span className="font-semibold tabular-nums">{ch.hp_current}</span> / {ch.hp_max} ·{" "}
          {HP_STATUS_LABEL[hpStatus({ current: ch.hp_current, max: ch.hp_max, deathSaves: ch.death_saves })]}
        </p>
      ) : null}
      <a
        href={`/campaigns/${campaignId}/characters/${token.character_id}`}
        target="_blank"
        rel="noreferrer"
        className="text-sm text-accent hover:underline"
      >
        Apri la scheda ↗
      </a>
    </Section>
  );
}

/** Istanza di mostro/NPC: PF propri, condizioni e blocco statistiche con i tiri. */
function TokenStats({
  campaignId,
  token,
  scale,
  setTokens,
  patchToken,
}: {
  campaignId: string;
  token: MapToken;
  scale: MapScale;
  setTokens: React.Dispatch<React.SetStateAction<MapToken[]>>;
  patchToken: (id: string, patch: TokenPatch, delay?: number) => void;
}) {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getTokenStats>> | "loading">("loading");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roller = useDmRoller(campaignId);

  useEffect(() => {
    let alive = true;
    getTokenStats(campaignId, token.id)
      .then((s) => alive && setStats(s))
      .catch(() => alive && setStats(null));
    return () => {
      alive = false;
    };
  }, [campaignId, token.id]);

  async function hp(change: Parameters<typeof changeTokenHp>[2]) {
    setError(null);
    setBusy(true);
    try {
      const next = await changeTokenHp(campaignId, token.id, change);
      setTokens((ts) => ts.map((t) => (t.id === next.id ? next : t)));
      setAmount("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modifica non riuscita.");
    } finally {
      setBusy(false);
    }
  }

  async function giveHp(mode: "average" | "roll") {
    setError(null);
    setBusy(true);
    try {
      const next = await resetTokenHp(campaignId, token.id, mode);
      setTokens((ts) => ts.map((t) => (t.id === next.id ? next : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Modifica non riuscita.");
    } finally {
      setBusy(false);
    }
  }

  const n = Number(amount);
  const valid = amount.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 9999;
  const max = token.hp_max;
  const current = token.hp_current ?? max ?? 0;
  const status = max != null ? hpStatus({ current, max }) : null;

  return (
    <Section title="Statistiche">
      {max == null ? (
        stats && stats !== "loading" ? (
          <div className="mb-3">
            <p className="mb-2 text-sm text-text-muted">Questo token non ha ancora punti ferita.</p>
            <div className="flex gap-2">
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void giveHp("average")}>
                PF medi
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void giveHp("roll")}>
                PF tirati
              </Button>
            </div>
          </div>
        ) : null
      ) : (
        <div className="mb-3">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <p className="font-display text-2xl font-semibold tabular-nums">
              {current}
              <span className="text-base text-text-muted"> / {max}</span>
              {token.hp_temp ? <span className="ml-1.5 text-sm text-info">+{token.hp_temp} temp</span> : null}
            </p>
            {status ? (
              <span className={cn("text-xs font-semibold", status === "down" ? "text-text-muted" : status === "bloodied" ? "text-danger" : status === "wounded" ? "text-gold" : "text-success")}>
                {HP_STATUS_LABEL[status]}
              </span>
            ) : null}
          </div>
          <div className="mb-3 h-2 overflow-hidden rounded-full bg-surface-3">
            <div
              className={cn("h-full rounded-full transition-all", status === "bloodied" ? "bg-danger" : status === "wounded" ? "bg-gold" : "bg-success")}
              style={{ width: `${max ? Math.min(100, (current / max) * 100) : 0}%` }}
            />
          </div>
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) void hp({ kind: "damage", amount: n });
            }}
          >
            <Input
              inputMode="numeric"
              aria-label="Quantità"
              placeholder="PF"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
              className="min-h-9 w-16 px-2 py-1.5 text-center"
            />
            <Button type="submit" size="sm" variant="danger" className="h-9 flex-1 px-2" disabled={!valid || busy}>
              Danni
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 flex-1 px-2 text-success"
              disabled={!valid || busy}
              onClick={() => void hp({ kind: "heal", amount: n })}
            >
              Cura
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 px-2"
              title="PF temporanei"
              disabled={!valid || busy}
              onClick={() => void hp({ kind: "temp", amount: n })}
            >
              Temp
            </Button>
          </form>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Row label="PF massimi">
              <NumberInput value={max} min={0} onChange={(v) => v != null && Number.isInteger(v) && void hp({ kind: "set", max: v })} />
            </Row>
            <Row label="PF attuali">
              <NumberInput
                value={current}
                min={0}
                onChange={(v) => v != null && Number.isInteger(v) && v <= max && void hp({ kind: "set", current: v })}
              />
            </Row>
          </div>
        </div>
      )}
      {error ? <p className="mb-2 text-sm text-danger">{error}</p> : null}

      <div className="mb-3">
        <p className="mb-1.5 text-xs font-medium text-text">Condizioni</p>
        <div className="flex flex-wrap gap-1">
          {CONDITIONS.map((cnd) => {
            const on = token.conditions.includes(cnd.key);
            return (
              <button
                key={cnd.key}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  patchToken(
                    token.id,
                    {
                      conditions: (on ? token.conditions.filter((k) => k !== cnd.key) : [...token.conditions, cnd.key]) as Condition[],
                    },
                    200,
                  )
                }
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] ring-1 transition-colors",
                  on ? "bg-accent text-on-accent ring-accent" : "text-text-muted ring-border hover:text-text",
                )}
              >
                {cnd.label}
              </button>
            );
          })}
        </div>
      </div>

      {stats === "loading" ? (
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <Loader2 size={12} className="animate-spin" /> Blocco statistiche…
        </p>
      ) : stats ? (
        <details className="group rounded-xl border border-border bg-surface-2/40" open>
          <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
            Blocco statistiche
            <a href={stats.href} target="_blank" rel="noreferrer" className="text-xs font-normal text-accent hover:underline">
              {stats.sourceName} ↗
            </a>
          </summary>
          <div className="border-t border-border px-3 py-2">
            <StatblockView
              name={token.name}
              statblock={stats.statblock}
              scale={scale}
              onRoll={roller.onRoll}
              compact
              header={<p className="text-[12px] italic text-text-muted">{statblockSubtitle(stats.statblock)}</p>}
            />
          </div>
        </details>
      ) : (
        <p className="text-xs text-text-muted">Nessun blocco statistiche (l&apos;NPC non ne ha uno).</p>
      )}
      {roller.element}
    </Section>
  );
}

function TokenDetails({
  token,
  map,
  scale,
  patchToken,
  onDelete,
}: {
  token: MapToken;
  map: GameMap;
  scale: MapScale;
  patchToken: (id: string, patch: TokenPatch, delay?: number) => void;
  onDelete: () => void;
}) {
  const u = scale.units;
  // I raggi sono salvati in caselle e mostrati nell'unità della scala.
  const toUnits = (cells: number) => Math.round(cells * scale.distance * 100) / 100;
  const toCells = (units: number) => units / scale.distance;
  return (
    <Section title="Token selezionato">
      <Row label="Nome" htmlFor="token-name">
        <Input
          id="token-name"
          className="min-h-9 py-1.5"
          defaultValue={token.name}
          onChange={(e) => e.target.value.trim() && patchToken(token.id, { name: e.target.value.trim() })}
        />
      </Row>
      <div className="grid grid-cols-2 gap-2">
        <Row label="Taglia" htmlFor="token-size">
          <Select
            id="token-size"
            className="min-h-9 py-1.5"
            value={String(token.size)}
            onChange={(e) => {
              const size = Number(e.target.value);
              patchToken(token.id, { size, ...snapTokenCenter(token, size, map) });
            }}
          >
            <option value="0.5">Minuscola (½)</option>
            <option value="1">Piccola/Media (1)</option>
            <option value="2">Grande (2)</option>
            <option value="3">Enorme (3)</option>
            <option value="4">Mastodontica (4)</option>
          </Select>
        </Row>
        <Row label="Colore">
          <input
            type="color"
            value={token.color ?? "#7a4a2a"}
            onChange={(e) => patchToken(token.id, { color: e.target.value })}
            className="h-9 w-full cursor-pointer rounded-lg border border-border bg-surface"
          />
        </Row>
      </div>

      <Toggle
        checked={token.hidden}
        onChange={(v) => patchToken(token.id, { hidden: v })}
        label="Nascosto ai giocatori"
      />
      <Toggle
        checked={token.vision_enabled}
        onChange={(v) => patchToken(token.id, { vision_enabled: v })}
        label="Ha visione"
      />
      {token.vision_enabled ? (
        <>
        <div className="grid grid-cols-2 gap-2">
          <Row label={`Vista (${u})`}>
            <NumberInput
              value={token.vision_range == null ? null : toUnits(token.vision_range)}
              min={0}
              step={scale.distance}
              allowEmpty
              placeholder="Illimitata"
              onChange={(v) => patchToken(token.id, { vision_range: v == null ? null : toCells(v) })}
            />
          </Row>
          <Row label={`Scurovisione (${u})`}>
            <NumberInput
              value={toUnits(token.darkvision_range)}
              min={0}
              step={scale.distance}
              onChange={(v) => patchToken(token.id, { darkvision_range: toCells(v ?? 0) })}
            />
          </Row>
        </div>
        <p className="-mt-1 mb-3 text-xs text-text-muted">
          {token.darkvision_range
            ? `Scurovisione: ${formatNumber(token.darkvision_range)} caselle.`
            : "D&D: scurovisione tipica 18 m / 60 ft (12 caselle)."}
        </p>
        </>
      ) : null}
      {!map.global_light && token.vision_enabled && !token.darkvision_range ? (
        <p className="mb-3 text-xs text-gold">Luce globale spenta e niente scurovisione: questo token non vede nulla.</p>
      ) : null}

      <Button type="button" variant="secondary" size="sm" onClick={onDelete}>
        <Trash2 />
        Rimuovi dalla mappa
      </Button>
    </Section>
  );
}
