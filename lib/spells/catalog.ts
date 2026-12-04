// Compendio incantesimi (Fase F): voci SRD 5.2 (data/srd/spells.json) e
// incantesimi homebrew della campagna (tabella campaign_spells), con la stessa forma.
// Modulo condiviso tra server e client: niente accesso al disco o al DB qui.

import { z } from "zod";
import { AreaSpecSchema, SpellEffectSchema, type AreaSpec, type SpellEffect } from "@/lib/rules/dnd5e/sheet";
import { CLASSES } from "@/lib/rules/dnd5e/classes";

export const CAST_TIMES = ["action", "bonus", "reaction", "long"] as const;

export const CAST_TIME_LABEL: Record<(typeof CAST_TIMES)[number], string> = {
  action: "1 azione",
  bonus: "1 azione bonus",
  reaction: "1 reazione",
  long: "Più lungo",
};

export const SPELL_SCHOOLS = [
  "abiurazione",
  "ammaliamento",
  "divinazione",
  "evocazione",
  "illusione",
  "invocazione",
  "necromanzia",
  "trasmutazione",
] as const;

/** Classi incantatrici SRD (chiavi come in classes.ts). */
export const SPELL_CLASSES = CLASSES.filter((c) => c.caster !== "none").map((c) => ({ key: c.key, label: c.label }));

const text = (max: number) => z.string().max(max).default("");

/** Voce del compendio (senza chiave): è anche il contenuto di campaign_spells.data. */
export const CompendiumSpellSchema = z.object({
  name: z.string().trim().min(1).max(120),
  nameEn: text(120),
  level: z.number().int().min(0).max(9).default(1),
  school: text(40),
  classes: z.array(z.string().max(40)).max(20).default([]),
  castTime: z.enum(CAST_TIMES).default("action"),
  /** Tempo di lancio per esteso ("1 azione", "1 minuto"…). */
  castingText: text(80),
  /** Reazioni: quando si può lanciare. */
  reaction: text(300),
  range: text(80),
  components: text(300),
  duration: text(120),
  concentration: z.boolean().default(false),
  ritual: z.boolean().default(false),
  desc: z.string().max(20_000).default(""),
  higher: z.string().max(4000).default(""),
  area: AreaSpecSchema.nullable().default(null),
  effect: SpellEffectSchema.nullable().default(null),
});
export type CompendiumSpell = z.infer<typeof CompendiumSpellSchema>;

export type SpellSource = "srd" | "campaign";

/** Riga dell'elenco (senza descrizione): basta per cercare e per aggiungere alla scheda. */
export interface SpellIndexEntry {
  /** "srd:fireball" o "camp:<uuid>". */
  ref: string;
  source: SpellSource;
  name: string;
  nameEn: string;
  level: number;
  school: string;
  classes: string[];
  castTime: CompendiumSpell["castTime"];
  castingText: string;
  range: string;
  components: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  area: AreaSpec | null;
  effect: SpellEffect | null;
}

export function toIndexEntry(ref: string, source: SpellSource, s: CompendiumSpell): SpellIndexEntry {
  return {
    ref,
    source,
    name: s.name,
    nameEn: s.nameEn,
    level: s.level,
    school: s.school,
    classes: s.classes,
    castTime: s.castTime,
    castingText: s.castingText,
    range: s.range,
    components: s.components,
    duration: s.duration,
    concentration: s.concentration,
    ritual: s.ritual,
    area: s.area,
    effect: s.effect,
  };
}

/** "1 azione · 36 m · V, S · Istantanea" */
export function spellInfoLine(s: Pick<SpellIndexEntry, "castingText" | "range" | "components" | "duration" | "ritual">) {
  const comps = s.components.replace(/\s*\(.*\)$/, "");
  return [s.castingText, s.range, comps, s.duration, s.ritual ? "rituale" : ""].filter(Boolean).join(" · ");
}

/** Valore per l'operazione "add" della lista spellcasting.spells. */
export function sheetEntryFromCompendium(s: SpellIndexEntry) {
  return {
    name: s.name,
    level: s.level,
    prepared: true,
    concentration: s.concentration,
    ritual: s.ritual,
    area: s.area,
    effect: s.effect,
    ref: s.ref,
    info: spellInfoLine(s).slice(0, 400),
  };
}

export const SPELL_LEVEL_LABEL = (l: number) => (l === 0 ? "Trucchetto" : `${l}° livello`);

/** Etichetta breve del tipo di meccanica, per elenchi e badge. */
export function mechanicLabel(s: { area: AreaSpec | null; effect: SpellEffect | null }) {
  if (s.area) return "Area";
  switch (s.effect?.kind) {
    case "attack":
      return "Attacco";
    case "save":
      return "TS";
    case "auto":
      return "Colpo sicuro";
    case "heal":
      return "Cura";
    default:
      return null;
  }
}

/** Ricerca senza accenti e maiuscole, su nome italiano e inglese. */
export function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}
