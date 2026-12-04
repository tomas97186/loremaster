// Blocco statistiche di mostri e NPC (formato D&D 2024 / SRD 5.2).
// Come per la scheda: si salvano gli input, i valori derivati (modificatori,
// tiri salvezza, iniziativa, competenza, PE) si calcolano qui. Modulo puro.

import { z } from "zod";
import { ABILITIES, SKILLS, SKILL_KEYS, abilityModifier, type Ability, type Skill } from "./core";

export const STATBLOCK_SCHEMA_VERSION = 1;

// ---------------------------------------------------------------------------
// tabelle
// ---------------------------------------------------------------------------

/** label = "taglia …" (femminile); masc = accordato con i tipi maschili ("Drago Enorme", "Folletto Piccolo"). */
export const SIZES = [
  { key: "tiny", label: "Minuscola", masc: "Minuscolo", cells: 0.5 },
  { key: "small", label: "Piccola", masc: "Piccolo", cells: 1 },
  { key: "medium", label: "Media", masc: "Medio", cells: 1 },
  { key: "large", label: "Grande", masc: "Grande", cells: 2 },
  { key: "huge", label: "Enorme", masc: "Enorme", cells: 3 },
  { key: "gargantuan", label: "Mastodontica", masc: "Mastodontico", cells: 4 },
] as const;
export type CreatureSize = (typeof SIZES)[number]["key"];
const SIZE_KEYS = SIZES.map((s) => s.key) as unknown as readonly [CreatureSize, ...CreatureSize[]];

export function sizeInfo(size: string) {
  return SIZES.find((s) => s.key === size) ?? SIZES[2];
}

export const CREATURE_TYPES = [
  { key: "aberration", label: "Aberrazione", fem: true },
  { key: "beast", label: "Bestia", fem: true },
  { key: "celestial", label: "Celestiale", fem: false },
  { key: "construct", label: "Costrutto", fem: false },
  { key: "dragon", label: "Drago", fem: false },
  { key: "elemental", label: "Elementale", fem: false },
  { key: "fey", label: "Folletto", fem: false },
  { key: "fiend", label: "Immondo", fem: false },
  { key: "giant", label: "Gigante", fem: false },
  { key: "humanoid", label: "Umanoide", fem: false },
  { key: "monstrosity", label: "Mostruosità", fem: true },
  { key: "ooze", label: "Melma", fem: true },
  { key: "plant", label: "Vegetale", fem: false },
  { key: "undead", label: "Non morto", fem: false },
] as const;

const ALIGNMENTS: Record<string, string> = {
  "lawful good": "legale buono",
  "neutral good": "neutrale buono",
  "chaotic good": "caotico buono",
  "lawful neutral": "legale neutrale",
  neutral: "neutrale",
  "chaotic neutral": "caotico neutrale",
  "lawful evil": "legale malvagio",
  "neutral evil": "neutrale malvagio",
  "chaotic evil": "caotico malvagio",
  unaligned: "senza allineamento",
};

/** Allineamenti SRD in italiano (il testo libero homebrew resta com'è). */
export function alignmentLabel(alignment: string) {
  return ALIGNMENTS[alignment.trim().toLowerCase()] ?? alignment;
}

/** Etichetta italiana del tipo (i tipi homebrew restano come sono). */
export function creatureTypeLabel(type: string) {
  return CREATURE_TYPES.find((t) => t.key === type.toLowerCase())?.label ?? type;
}

/** Grado di sfida → PE e bonus di competenza (SRD 5.2). */
export const CR_TABLE = [
  { cr: "0", value: 0, xp: 10, pb: 2 },
  { cr: "1/8", value: 0.125, xp: 25, pb: 2 },
  { cr: "1/4", value: 0.25, xp: 50, pb: 2 },
  { cr: "1/2", value: 0.5, xp: 100, pb: 2 },
  { cr: "1", value: 1, xp: 200, pb: 2 },
  { cr: "2", value: 2, xp: 450, pb: 2 },
  { cr: "3", value: 3, xp: 700, pb: 2 },
  { cr: "4", value: 4, xp: 1100, pb: 2 },
  { cr: "5", value: 5, xp: 1800, pb: 3 },
  { cr: "6", value: 6, xp: 2300, pb: 3 },
  { cr: "7", value: 7, xp: 2900, pb: 3 },
  { cr: "8", value: 8, xp: 3900, pb: 3 },
  { cr: "9", value: 9, xp: 5000, pb: 4 },
  { cr: "10", value: 10, xp: 5900, pb: 4 },
  { cr: "11", value: 11, xp: 7200, pb: 4 },
  { cr: "12", value: 12, xp: 8400, pb: 4 },
  { cr: "13", value: 13, xp: 10000, pb: 5 },
  { cr: "14", value: 14, xp: 11500, pb: 5 },
  { cr: "15", value: 15, xp: 13000, pb: 5 },
  { cr: "16", value: 16, xp: 15000, pb: 5 },
  { cr: "17", value: 17, xp: 18000, pb: 6 },
  { cr: "18", value: 18, xp: 20000, pb: 6 },
  { cr: "19", value: 19, xp: 22000, pb: 6 },
  { cr: "20", value: 20, xp: 25000, pb: 6 },
  { cr: "21", value: 21, xp: 33000, pb: 7 },
  { cr: "22", value: 22, xp: 41000, pb: 7 },
  { cr: "23", value: 23, xp: 50000, pb: 7 },
  { cr: "24", value: 24, xp: 62000, pb: 7 },
  { cr: "25", value: 25, xp: 75000, pb: 8 },
  { cr: "26", value: 26, xp: 90000, pb: 8 },
  { cr: "27", value: 27, xp: 105000, pb: 8 },
  { cr: "28", value: 28, xp: 120000, pb: 8 },
  { cr: "29", value: 29, xp: 135000, pb: 9 },
  { cr: "30", value: 30, xp: 155000, pb: 9 },
] as const;
export type ChallengeRating = (typeof CR_TABLE)[number]["cr"];
export const CR_KEYS = CR_TABLE.map((c) => c.cr) as unknown as readonly [ChallengeRating, ...ChallengeRating[]];

export function crInfo(cr: string) {
  return CR_TABLE.find((c) => c.cr === cr) ?? CR_TABLE[4];
}

/** Valore numerico (0.25, 3…) → chiave del GS ("1/4", "3"). */
export function crFromNumber(value: number): ChallengeRating {
  let best: (typeof CR_TABLE)[number] = CR_TABLE[0];
  for (const c of CR_TABLE) if (Math.abs(c.value - value) < Math.abs(best.value - value)) best = c;
  return best.cr;
}

// ---------------------------------------------------------------------------
// schema
// ---------------------------------------------------------------------------

const text = (max = 200) => z.string().max(max).default("");
const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);
const abilityKey = z.enum(ABILITIES);

export const StatblockEntrySchema = z.object({
  id: z.string().min(1).max(64),
  name: text(160),
  /** Testo con markdown minimo (**grassetto**, _corsivo_, elenchi "- "). */
  desc: z.string().max(10_000).default(""),
});
export type StatblockEntry = z.infer<typeof StatblockEntrySchema>;

const entries = (max: number) => z.array(StatblockEntrySchema).max(max).default([]);

export const StatblockSchema = z.object({
  schema_version: z.literal(STATBLOCK_SCHEMA_VERSION).default(STATBLOCK_SCHEMA_VERSION),
  size: z.enum(SIZE_KEYS).default("medium"),
  /** Tipo di creatura: chiave SRD (es. "humanoid") o testo libero. */
  type: text(60),
  /** Etichetta tra parentesi dopo il tipo (es. "goblinoide", "mago"). */
  tags: text(80),
  alignment: text(60),

  ac: int(0, 40, 10),
  acNote: text(120),
  hp: z
    .object({
      average: int(0, 9999, 1),
      /** Formula dei dadi vita (es. "2d6", "19d12+133"). */
      formula: text(60),
    })
    .prefault({}),
  /** Velocità in piedi, come nella SRD (5 ft = una casella). */
  speed: z
    .object({
      walk: int(0, 1000, 30),
      fly: int(0, 1000, 0),
      swim: int(0, 1000, 0),
      climb: int(0, 1000, 0),
      burrow: int(0, 1000, 0),
      hover: z.boolean().default(false),
    })
    .prefault({}),
  /** Bonus d'iniziativa scritto nel blocco (null = modificatore di DES). */
  initiative: z.number().int().min(-20).max(40).nullable().default(null),

  abilities: z
    .object(Object.fromEntries(ABILITIES.map((a) => [a, int(1, 30, 10)])) as Record<Ability, ReturnType<typeof int>>)
    .prefault({}),
  /** Tiri salvezza diversi dal modificatore (competenza o altro), come totale. */
  saves: z.partialRecord(abilityKey, z.number().int().min(-20).max(40)).default({}),
  /** Abilità indicate nel blocco, come totale. */
  skills: z.partialRecord(z.enum(SKILL_KEYS), z.number().int().min(-20).max(40)).default({}),

  vulnerabilities: text(300),
  resistances: text(300),
  immunities: text(300),
  conditionImmunities: text(300),

  /** Sensi in piedi (0 = assente). */
  senses: z
    .object({
      darkvision: int(0, 10000, 0),
      blindsight: int(0, 10000, 0),
      tremorsense: int(0, 10000, 0),
      truesight: int(0, 10000, 0),
      other: text(200),
    })
    .prefault({}),
  /** Percezione passiva scritta nel blocco (null = 10 + Percezione). */
  passivePerception: z.number().int().min(0).max(60).nullable().default(null),
  languages: text(300),
  telepathy: int(0, 10000, 0),

  cr: z.enum(CR_KEYS).default("1"),
  /** PE diversi da quelli del GS (es. "o 1.100 PE nella tana"); null = dalla tabella. */
  xpOverride: z.number().int().min(0).max(1_000_000).nullable().default(null),

  traits: entries(60),
  actions: entries(60),
  bonusActions: entries(30),
  reactions: entries(30),
  legendaryActions: entries(30),
  /** Usi di azioni leggendarie per round. */
  legendaryUses: int(0, 10, 0),
  legendaryNote: text(300),
});

export type Statblock = z.infer<typeof StatblockSchema>;

export const STATBLOCK_LISTS = ["traits", "actions", "bonusActions", "reactions", "legendaryActions"] as const;
export type StatblockList = (typeof STATBLOCK_LISTS)[number];

export const STATBLOCK_LIST_LABEL: Record<StatblockList, string> = {
  traits: "Tratti",
  actions: "Azioni",
  bonusActions: "Azioni bonus",
  reactions: "Reazioni",
  legendaryActions: "Azioni leggendarie",
};

export function emptyStatblock(): Statblock {
  return StatblockSchema.parse({});
}

/**
 * Legge un blocco salvato. Tollera documenti incompleti: i campi non validi
 * tornano al valore predefinito, le voci valide delle liste si conservano.
 */
export function readStatblock(raw: unknown): Statblock {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const full = StatblockSchema.safeParse(obj);
  if (full.success) return full.data;
  const shape = StatblockSchema.shape;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const field = shape[key].safeParse(obj[key]);
    if (field.success) {
      out[key] = field.data;
      continue;
    }
    const value = obj[key];
    out[key] =
      (STATBLOCK_LISTS as readonly string[]).includes(key) && Array.isArray(value)
        ? value.flatMap((v) => {
            const r = StatblockEntrySchema.safeParse(v);
            return r.success ? [r.data] : [];
          })
        : shape[key].parse(undefined);
  }
  return out as Statblock;
}

// ---------------------------------------------------------------------------
// calcoli
// ---------------------------------------------------------------------------

export interface ComputedStatblock {
  modifiers: Record<Ability, number>;
  /** Tutti e sei i tiri salvezza (valore del blocco o modificatore). */
  saves: Record<Ability, number>;
  /** Solo le abilità indicate nel blocco, in ordine alfabetico italiano. */
  skills: { key: Skill; label: string; bonus: number }[];
  initiative: number;
  proficiencyBonus: number;
  xp: number;
  passivePerception: number;
  /** Velocità a terra in caselle (5 ft = 1). */
  speedCells: number;
  /** Lato del token in caselle. */
  tokenSize: number;
  /** Scurovisione in caselle. */
  darkvisionCells: number;
  crValue: number;
}

export function computeStatblock(sb: Statblock): ComputedStatblock {
  const modifiers = Object.fromEntries(ABILITIES.map((a) => [a, abilityModifier(sb.abilities[a])])) as Record<
    Ability,
    number
  >;
  const saves = Object.fromEntries(ABILITIES.map((a) => [a, sb.saves[a] ?? modifiers[a]])) as Record<Ability, number>;
  const skills = SKILLS.filter((s) => sb.skills[s.key] != null).map((s) => ({
    key: s.key as Skill,
    label: s.label,
    bonus: sb.skills[s.key]!,
  }));
  const cr = crInfo(sb.cr);
  return {
    modifiers,
    saves,
    skills,
    initiative: sb.initiative ?? modifiers.dex,
    proficiencyBonus: cr.pb,
    xp: sb.xpOverride ?? cr.xp,
    passivePerception: sb.passivePerception ?? 10 + (sb.skills.perception ?? modifiers.wis),
    speedCells: Math.floor(sb.speed.walk / 5),
    tokenSize: sizeInfo(sb.size).cells,
    darkvisionCells: Math.floor(sb.senses.darkvision / 5),
    crValue: cr.value,
  };
}

/** Bonus di un'abilità (anche se non indicata nel blocco: modificatore). */
export function statblockSkill(sb: Statblock, skill: Skill): number {
  const s = SKILLS.find((x) => x.key === skill)!;
  return sb.skills[skill] ?? abilityModifier(sb.abilities[s.ability]);
}

/** "Folletto Piccolo", "Bestia Minuscola" (taglia accordata con il tipo). */
export function typeSizeLabel(type: string, size: string): string {
  const known = CREATURE_TYPES.find((t) => t.key === type.toLowerCase());
  const s = sizeInfo(size);
  return `${type ? creatureTypeLabel(type) : "Creatura"} ${known && !known.fem ? s.masc : s.label}`;
}

/** Riassunto del blocco: "Umanoide Medio (goblinoide), neutrale malvagio". */
export function statblockSubtitle(sb: Statblock): string {
  const head = `${typeSizeLabel(sb.type, sb.size)}${sb.tags ? ` (${sb.tags})` : ""}`;
  return sb.alignment ? `${head}, ${alignmentLabel(sb.alignment)}` : head;
}

/** PE totali di un gruppo di mostri (somma semplice, regola 2024). */
export function encounterXp(groups: { xp: number; quantity: number }[]): number {
  return groups.reduce((s, g) => s + g.xp * g.quantity, 0);
}
