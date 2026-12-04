"use client";

import { useState } from "react";
import { Check, Crosshair, Dices, Flame, Smartphone, X } from "lucide-react";
import type { CombatArea, DmCombatant } from "@/lib/combat/types";
import { AREA_SHAPES, AREA_SHAPE_LABEL, AREA_SIZE_LABEL, areaDamageFor, type AreaShape } from "@/lib/combat/area";
import type { DamageMultiplier } from "@/lib/combat/rules";
import { ABILITIES, ABILITY_LABEL, DAMAGE_TYPES, conditionLabel, type Ability, type Condition } from "@/lib/rules/dnd5e";
import type { Point } from "@/lib/maps/geometry";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { dmCastArea, dmRollAreaSaves, resolveArea } from "../combat-actions";

type Result = { ok: true; data?: unknown } | { ok: false; error: string };
type Run = <T extends Result>(task: () => Promise<T>) => Promise<T | null>;

/** Area che il DM sta preparando: la mappa la mostra e un clic ne fissa il punto. */
export interface DmAreaDraft {
  casterId: string | null;
  name: string;
  shape: AreaShape;
  size: number;
  width: number;
  range: number;
  save: Ability;
  dc: number;
  damage: string;
  damageType: string;
  onSave: "half" | "none";
  aim: Point | null;
  /** Clic fatto: il movimento del mouse non sposta più l'area. */
  fixed: boolean;
  /** Pedine nell'area da risparmiare. */
  exclude: string[];
  /** Voce del blocco o incantesimo del mostro (ne scala gli usi). */
  via?: string | null;
  spell?: string | null;
  /** Condizione per chi fallisce il TS. */
  condition?: string | null;
}

/** Creatura nell'area secondo l'anteprima (id = pedina). */
export interface AreaTarget {
  id: string;
  name: string;
  pc: boolean;
}

/**
 * Gittata "libera" per le aree del DM: il server non controlla la portata del DM
 * (checkReach: false), serve solo a dire "punto a scelta" invece di "su di sé" (0).
 */
export const FREE_RANGE = 10_000;

export function newDraft(caster: DmCombatant | null): DmAreaDraft {
  const first = caster?.area_actions[0];
  return {
    casterId: caster?.id ?? null,
    name: first?.name ?? "Area",
    shape: first?.shape ?? "sphere",
    size: first?.size ?? 6,
    width: first?.width ?? 1.5,
    range: FREE_RANGE,
    save: first?.save ?? "dex",
    dc: first?.dc ?? 13,
    damage: first?.damage ?? "8d6",
    damageType: first?.damageType ?? "",
    onSave: first?.onSave ?? "half",
    aim: null,
    fixed: false,
    exclude: [],
  };
}

const num = (v: string, def: number) => {
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : def;
};

/** Area del DM: soffio o azione di un mostro (precompilata dal blocco) oppure effetto libero. */
export function DmAreaTool({
  campaignId,
  combatId,
  combatants,
  draft,
  setDraft,
  targets,
  busy,
  run,
}: {
  campaignId: string;
  combatId: string;
  combatants: DmCombatant[];
  draft: DmAreaDraft;
  setDraft: (d: DmAreaDraft | null) => void;
  /** Bersagli stimati dall'anteprima (null = area non ancora sulla mappa). */
  targets: AreaTarget[] | null;
  busy: boolean;
  run: Run;
}) {
  const caster = combatants.find((c) => c.id === draft.casterId) ?? null;
  const upd = (patch: Partial<DmAreaDraft>) => setDraft({ ...draft, ...patch });
  const spared = new Set(draft.exclude);
  const toggle = (id: string) => upd({ exclude: spared.has(id) ? draft.exclude.filter((x) => x !== id) : [...draft.exclude, id] });
  const chosen = targets?.filter((t) => !spared.has(t.id)).length ?? 0;
  const fromSelf = draft.shape === "cone" || draft.shape === "line" || draft.shape === "emanation";

  async function launch() {
    const aim = draft.aim;
    if (!aim) return;
    const res = await run(() =>
      dmCastArea(campaignId, combatId, {
        casterId: draft.casterId,
        name: draft.name,
        shape: draft.shape,
        size: draft.size,
        width: draft.width,
        range: draft.range,
        save: draft.save,
        dc: draft.dc,
        damage: draft.damage,
        damageType: draft.damageType,
        onSave: draft.onSave,
        aim,
        exclude: (targets ?? []).filter((t) => spared.has(t.id)).map((t) => t.id),
        via: draft.via ?? null,
        spell: draft.spell ?? null,
        condition: (draft.condition ?? null) as Condition | null,
      }),
    );
    if (res?.ok) setDraft(null);
  }

  return (
    <div className="space-y-2 rounded-xl border-2 border-danger/50 bg-danger/5 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-semibold">
          <Flame size={15} className="text-danger" /> Area d&apos;effetto
        </p>
        {draft.via ? <span className="text-[11px] text-text-muted">dal blocco · scala gli usi</span> : null}
        <button type="button" aria-label="Chiudi" onClick={() => setDraft(null)} className="rounded p-1 text-text-muted hover:text-text">
          <X size={16} />
        </button>
      </div>

      <label className="block text-xs text-text-muted">
        Chi la crea
        <Select value={draft.casterId ?? ""} onChange={(e) => {
          const c = combatants.find((x) => x.id === e.target.value) ?? null;
          setDraft({ ...newDraft(c), aim: draft.aim, fixed: draft.fixed, via: null, spell: null, condition: null });
        }} className="mt-1">
          <option value="">Nessuno (punto sulla mappa)</option>
          {combatants.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </label>

      {caster?.area_actions.length ? (
        <label className="block text-xs text-text-muted">
          Dal blocco statistiche
          <Select
            value=""
            onChange={(e) => {
              const a = caster.area_actions[Number(e.target.value)];
              if (a) upd({ name: a.name, shape: a.shape, size: a.size, width: a.width, save: a.save, dc: a.dc, damage: a.damage, damageType: a.damageType, onSave: a.onSave, via: null, spell: null, condition: null });
            }}
            className="mt-1"
          >
            <option value="">Scegli un&apos;azione…</option>
            {caster.area_actions.map((a, i) => (
              <option key={i} value={i}>
                {a.name} — {AREA_SHAPE_LABEL[a.shape]} {a.size} m, TS {ABILITY_LABEL[a.save].short} CD {a.dc}
              </option>
            ))}
          </Select>
        </label>
      ) : null}

      <Input value={draft.name} maxLength={120} onChange={(e) => upd({ name: e.target.value })} aria-label="Nome" />

      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-text-muted">
          Forma
          <Select value={draft.shape} onChange={(e) => upd({ shape: e.target.value as AreaShape })} className="mt-1">
            {AREA_SHAPES.map((s) => (
              <option key={s} value={s}>
                {AREA_SHAPE_LABEL[s]}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-text-muted">
          {AREA_SIZE_LABEL[draft.shape]} (m)
          <Input inputMode="decimal" defaultValue={String(draft.size).replace(".", ",")} key={`s-${draft.name}-${draft.size}`} onBlur={(e) => upd({ size: num(e.target.value, draft.size) })} className="mt-1" />
        </label>
        {draft.shape === "line" ? (
          <label className="text-xs text-text-muted">
            Larghezza (m)
            <Input inputMode="decimal" defaultValue={String(draft.width).replace(".", ",")} key={`w-${draft.name}-${draft.width}`} onBlur={(e) => upd({ width: num(e.target.value, draft.width) })} className="mt-1" />
          </label>
        ) : !fromSelf && caster ? (
          <label className="text-xs text-text-muted">
            Origine
            <Select
              value={draft.range > 0 ? "point" : "self"}
              onChange={(e) => upd({ range: e.target.value === "self" ? 0 : FREE_RANGE, fixed: false })}
              className="mt-1"
            >
              <option value="point">Punto a scelta</option>
              <option value="self">Su di sé</option>
            </Select>
          </label>
        ) : (
          <p className="self-end pb-2 text-xs text-text-muted">{fromSelf && caster ? "Parte dal mostro." : "Clic: punto d'origine."}</p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-text-muted">
          TS
          <Select value={draft.save} onChange={(e) => upd({ save: e.target.value as Ability })} className="mt-1">
            {ABILITIES.map((a) => (
              <option key={a} value={a}>
                {ABILITY_LABEL[a].short}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-text-muted">
          CD
          <Input inputMode="numeric" value={String(draft.dc)} onChange={(e) => upd({ dc: Math.max(1, Math.min(40, Number(e.target.value.replace(/\D/g, "")) || 1)) })} className="mt-1" />
        </label>
        <label className="text-xs text-text-muted">
          Se riesce
          <Select value={draft.onSave} onChange={(e) => upd({ onSave: e.target.value as "half" | "none" })} className="mt-1">
            <option value="half">Metà</option>
            <option value="none">Niente</option>
          </Select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-text-muted">
          Danni
          <Input value={draft.damage} maxLength={60} onChange={(e) => upd({ damage: e.target.value })} className="mt-1 font-mono" />
        </label>
        <label className="text-xs text-text-muted">
          Tipo
          <Select value={draft.damageType} onChange={(e) => upd({ damageType: e.target.value })} className="mt-1">
            <option value="">—</option>
            {DAMAGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </label>
      </div>

      <p className="text-xs text-text-muted">
        {!draft.aim
          ? "Muovi il mouse sulla mappa per posizionarla, clic per fissarla."
          : targets
            ? targets.length
              ? `Bersagli: ${chosen} su ${targets.length} (clic su un nome per risparmiarlo).${draft.fixed ? "" : " Clic sulla mappa per fissare."}`
              : `Nessuna creatura nell'area.${draft.fixed ? "" : " Clic per fissare."}`
            : ""}
      </p>
      {targets?.length ? (
        <div className="flex flex-wrap gap-1.5">
          {targets.map((t) => {
            const off = spared.has(t.id);
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={!off}
                onClick={() => toggle(t.id)}
                title={off ? "Risparmiato: clic per colpirlo" : "Colpito: clic per risparmiarlo"}
                className={cn(
                  "inline-flex h-7 max-w-[12rem] items-center gap-1 rounded-lg border px-2 text-xs font-semibold",
                  off
                    ? "border-border text-text-muted line-through"
                    : t.pc
                      ? "border-info/40 bg-info/10 text-info"
                      : "border-danger/40 bg-danger/10 text-danger",
                )}
              >
                {off ? <X size={12} className="shrink-0" /> : <Check size={12} className="shrink-0" />}
                <span className="truncate">{t.name}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <Button type="button" className="w-full" disabled={busy || !draft.aim || !draft.name.trim()} onClick={() => void launch()}>
        <Crosshair /> Lancia {draft.fixed ? "" : "(clic sulla mappa)"}
      </Button>
    </div>
  );
}

const MULTS: DamageMultiplier[] = [1, 0.5, 2, 0];
const MULT_LABEL: Record<DamageMultiplier, string> = { 1: "×1", 0.5: "½", 2: "×2", 0: "0" };

/** Area in attesa: TS di ciascun bersaglio, danni (con resistenze) e conferma. */
export function PendingArea({
  campaignId,
  area: a,
  byId,
  busy,
  run,
  setNotes,
}: {
  campaignId: string;
  area: CombatArea;
  byId: Map<string, DmCombatant>;
  busy: boolean;
  run: Run;
  setNotes: (n: string[]) => void;
}) {
  const [edits, setEdits] = useState<Record<string, { success?: boolean; mult?: DamageMultiplier; damage?: string }>>({});
  const caster = a.caster_id ? byId.get(a.caster_id) : null;
  const hasSave = a.kind === "area" || a.kind === "save";
  const heal = a.kind === "heal";
  const noDamage = hasSave && (a.damage_formula === "0" || a.damage_formula === "");
  const waiting = hasSave ? a.targets.filter((t) => t.save_total == null) : [];

  const rows = a.targets.map((t) => {
    const e = edits[t.id] ?? {};
    const success = hasSave ? (e.success ?? t.success) : null;
    const mult = heal ? 1 : (e.mult ?? ((MULTS as number[]).includes(t.multiplier) ? (t.multiplier as DamageMultiplier) : 1));
    const auto = hasSave ? areaDamageFor(a.damage_total, success, a.on_save, mult) : Math.floor((t.damage_total ?? 0) * mult);
    const damage = e.damage !== undefined ? e.damage : String(auto);
    return { t, c: byId.get(t.combatant_id), success, mult, damage };
  });
  const set = (id: string, patch: { success?: boolean; mult?: DamageMultiplier; damage?: string }) =>
    setEdits((s) => ({ ...s, [id]: { ...s[id], ...patch, ...(patch.damage === undefined && ("success" in patch || "mult" in patch) ? { damage: undefined } : {}) } }));

  const apply = async () => {
    const res = await run(() =>
      resolveArea(campaignId, a.id, {
        outcome: "apply",
        targets: rows.map((r) => ({ id: r.t.id, damage: Math.max(0, Math.floor(Number(r.damage) || 0)), success: r.success })),
      }),
    );
    if (res?.ok && res.data?.notes.length) setNotes(res.data.notes);
  };

  const kindLabel =
    a.kind === "area" && a.geometry
      ? AREA_SHAPE_LABEL[a.geometry.shape]
      : a.kind === "save"
        ? "Bersagli scelti"
        : a.kind === "auto"
          ? "Colpisce sempre"
          : "Cura";
  const applyLabel = heal ? "Applica cure" : noDamage ? "Applica" : "Applica danni";

  return (
    <div className={cn("rounded-xl border-2 p-3 text-sm", heal ? "border-success/60 bg-success/5" : "border-gold/60 bg-gold/5")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {a.name}
            {caster ? <span className="font-normal text-text-muted"> · {caster.name}</span> : null}
          </p>
          <p className="text-xs text-text-muted">
            {kindLabel}
            {hasSave && a.save_ability ? ` · TS ${ABILITY_LABEL[a.save_ability].short} CD ${a.dc}` : ""}
            {hasSave && !noDamage ? (
              <>
                {" "}
                · danni <span className="font-mono font-semibold text-text">{a.damage_total}</span> ({a.damage_formula}
                {a.damage_type ? ` ${a.damage_type}` : ""})
              </>
            ) : !hasSave ? (
              <>
                {" "}
                · {a.damage_formula}
                {a.kind === "auto" ? " per dardo" : ""}
                {a.damage_type ? ` ${a.damage_type}` : ""}
              </>
            ) : null}
            {a.condition ? ` · ${conditionLabel(a.condition)} se fallisce` : ""}
            {a.manual ? " · dadi fisici" : ""}
            {a.slot_level ? ` · slot ${a.slot_level}°` : ""}
          </p>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-text-muted">Nessuna creatura colpita.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {rows.map(({ t, c, success, mult, damage }) => (
            <li key={t.id} className="flex items-center gap-1.5 rounded-lg bg-surface-2/70 px-2 py-1">
              <span className={cn("min-w-0 flex-1 truncate", c?.kind === "pc" && "text-info")}>
                {c?.name ?? "?"}
                {t.hits > 1 ? <span className="text-xs text-text-muted"> ×{t.hits}</span> : null}
              </span>
              {hasSave ? (
                <>
                  {t.save_total == null ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-text-muted" title="In attesa del tiro dal telefono">
                      <Smartphone size={12} /> attende
                    </span>
                  ) : (
                    <span
                      className="shrink-0 font-mono text-xs"
                      title={`d20: ${t.save_natural ?? "?"} · ${t.save_source === "dm" ? "tirato dal DM" : t.save_source === "manual" ? "dado fisico" : "app"}`}
                    >
                      {t.save_total}
                    </span>
                  )}
                  <button
                    type="button"
                    title="Esito del tiro salvezza (clic per cambiarlo)"
                    onClick={() => set(t.id, { success: !success })}
                    disabled={t.save_total == null && success == null}
                    className={cn(
                      "h-6 shrink-0 rounded px-1.5 text-[11px] font-semibold",
                      success == null ? "text-text-muted" : success ? "bg-success/15 text-success" : "bg-danger/15 text-danger",
                    )}
                  >
                    {success == null ? "—" : success ? "riesce" : "fallisce"}
                  </button>
                </>
              ) : (
                <span className="shrink-0 font-mono text-[11px] text-text-muted" title="Tiro">
                  {t.damage_formula}
                </span>
              )}
              {!heal && !noDamage ? (
                <select
                  value={mult}
                  onChange={(e) => set(t.id, { mult: Number(e.target.value) as DamageMultiplier })}
                  className="h-6 shrink-0 rounded border border-border bg-surface px-0.5 text-[11px]"
                  aria-label="Difese"
                >
                  {MULTS.map((m) => (
                    <option key={m} value={m}>
                      {MULT_LABEL[m]}
                    </option>
                  ))}
                </select>
              ) : null}
              {!noDamage ? (
                <input
                  inputMode="numeric"
                  aria-label={`${heal ? "Cure" : "Danni"} a ${c?.name ?? ""}`}
                  value={damage}
                  onChange={(e) => set(t.id, { damage: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                  className={cn("h-6 w-12 shrink-0 rounded border border-border bg-surface text-center font-mono text-xs", heal && "text-success")}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {waiting.length ? (
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => void run(() => dmRollAreaSaves(campaignId, a.id))}>
            <Dices /> Tira i {waiting.length} TS mancanti
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          className="flex-1"
          disabled={busy}
          onClick={() => {
            if (waiting.length && !window.confirm("Alcuni giocatori non hanno ancora tirato: per loro conta il TS fallito. Applicare comunque?")) return;
            void apply();
          }}
        >
          {applyLabel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          title="Annulla: slot e Azione tornano a chi l'ha creata"
          onClick={() => window.confirm("Annullare? Slot e Azione tornano a chi l'ha lanciato.") && void run(() => resolveArea(campaignId, a.id, { outcome: "cancel" }))}
        >
          Annulla
        </Button>
      </div>
    </div>
  );
}
