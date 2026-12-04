// Documento "scheda" (colonna characters.sheet): solo gli INPUT del giocatore.
// Tutto ciò che si può calcolare sta in compute.ts. I campi usati in
// combattimento (PF, CA, velocità, condizioni…) sono invece colonne SQL.

import { z } from "zod";
import { ABILITIES, CONDITION_KEYS, SKILL_KEYS, WEAPON_MASTERIES, type Ability } from "./core";
import { classInfo, matchClass } from "./classes";
import { AREA_SHAPES } from "@/lib/combat/area";

export const SHEET_SCHEMA_VERSION = 1;

const text = (max = 200) => z.string().max(max).default("");
const longText = () => z.string().max(20_000).default("");
const int = (min: number, max: number, def: number) => z.number().int().min(min).max(max).default(def);
const id = z.string().min(1).max(64);
const abilityKey = z.enum(ABILITIES);

const abilityMap = (def: number, min: number, max: number) =>
  z
    .object(Object.fromEntries(ABILITIES.map((a) => [a, int(min, max, def)])) as Record<Ability, ReturnType<typeof int>>)
    .prefault({});

const optionalNumber = z.number().int().min(-99).max(99).nullable().default(null);

export const ClassEntrySchema = z.object({
  id,
  /** Classe SRD di riferimento (es. "wizard"); null = classe homebrew. */
  key: z.string().max(40).nullable().default(null),
  name: text(80),
  subclass: text(80),
  level: int(1, 20, 1),
  hitDie: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10), z.literal(12)]).default(8),
  caster: z.enum(["none", "full", "half", "third", "pact"]).default("none"),
  spellAbility: abilityKey.nullable().default(null),
  hitDiceUsed: int(0, 20, 0),
});

export const FeatSchema = z.object({
  id,
  name: text(120),
  description: longText(),
});

const metres = (def: number | null) => z.number().min(0).max(10_000).nullable().default(def);

/** Area d'effetto con tiro salvezza (Fase E): incantesimi e attacchi come il soffio. */
export const AreaSpecSchema = z.object({
  shape: z.enum(AREA_SHAPES).default("sphere"),
  /** Raggio, lunghezza, lato o distanza (m). */
  size: z.number().min(0).max(1000).default(6),
  /** Larghezza della linea (m). */
  width: z.number().min(0).max(100).default(1.5),
  /** Gittata (m): 0 = parte da chi la crea. */
  range: z.number().min(0).max(10_000).default(0),
  save: abilityKey.default("dex"),
  /** CD: degli incantesimi, 8 + competenza + caratteristica dell'attacco, oppure fissa. */
  dc: z.enum(["spell", "ability", "fixed"]).default("spell"),
  dcFixed: int(1, 40, 13),
  damage: z.string().max(60).default("8d6"),
  damageType: text(40),
  onSave: z.enum(["half", "none"]).default("half"),
  castTime: z.enum(["action", "bonus"]).default("action"),
  /** Dadi in più per ogni livello di slot sopra quello dell'incantesimo (es. "1d6"). */
  upcastDice: z.string().max(20).default(""),
  /** Trucchetto: dadi ×2 al 5° livello, ×3 all'11°, ×4 al 17°. */
  cantripScaling: z.boolean().default(false),
  /** Condizione per chi fallisce il TS (es. Ragnatela → Trattenuto). */
  condition: z.enum(CONDITION_KEYS).nullable().default(null),
});
export type AreaSpec = z.infer<typeof AreaSpecSchema>;

export const SPELL_EFFECT_KINDS = ["attack", "save", "auto", "heal"] as const;
export type SpellEffectKind = (typeof SPELL_EFFECT_KINDS)[number];

/**
 * Incantesimo su bersagli scelti (Fase F): tiro per colpire (Raggio Rovente),
 * TS di uno o più bersagli (Blocca Persone), colpo sicuro (Dardo Incantato), cura.
 */
export const SpellEffectSchema = z.object({
  kind: z.enum(SPELL_EFFECT_KINDS).default("attack"),
  /** Solo attacchi: in mischia o a distanza. */
  attackKind: z.enum(["melee", "ranged"]).default("ranged"),
  /** Gittata (m); 1,5 = contatto. */
  range: z.number().min(0).max(10_000).default(18),
  /** Raggi o dardi (attacco, colpo sicuro) o bersagli massimi (TS, cura). */
  count: int(1, 20, 1),
  /** Raggi, dardi o bersagli in più per ogni livello di slot superiore. */
  countUpcast: int(0, 10, 0),
  /** Trucchetto: raggi ×2 al 5° livello, ×3 all'11°, ×4 al 17° (Deflagrazione Occulta). */
  countScaling: z.boolean().default(false),
  /** Danni (o cure) per raggio, dardo o bersaglio; vuoto = nessuno. */
  damage: z.string().max(60).default("1d10"),
  damageType: text(40),
  /** Aggiunge il modificatore di caratteristica da incantatore (Cura Ferite). */
  addAbility: z.boolean().default(false),
  upcastDice: z.string().max(20).default(""),
  cantripScaling: z.boolean().default(false),
  save: abilityKey.default("dex"),
  dc: z.enum(["spell", "fixed"]).default("spell"),
  dcFixed: int(1, 40, 13),
  onSave: z.enum(["half", "none"]).default("none"),
  /** Condizione se il TS fallisce o se l'attacco colpisce. */
  condition: z.enum(CONDITION_KEYS).nullable().default(null),
  castTime: z.enum(["action", "bonus"]).default("action"),
});
export type SpellEffect = z.infer<typeof SpellEffectSchema>;

/**
 * Schede salvate prima della Fase D: la gittata era solo testo ("Mischia",
 * "24/96 m", "80/320 ft"). Se manca il tipo, lo si ricava da lì.
 */
export function migrateAttackRange(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || "kind" in raw) return raw;
  const obj = raw as Record<string, unknown>;
  const text = typeof obj.range === "string" ? obj.range.toLowerCase() : "";
  const feet = /\b(ft|piedi|feet)\b/.test(text);
  const num = (v: string) => {
    const n = Number(v.replace(",", "."));
    return Math.round((feet ? n * 0.3 : n) * 10) / 10;
  };
  const pair = text.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/);
  if (pair) return { ...obj, kind: "ranged", rangeNormal: num(pair[1]), rangeLong: num(pair[2]) };
  const single = text.match(/(\d+(?:[.,]\d+)?)/);
  if (single && /portata|reach|mischia|melee/.test(text)) return { ...obj, kind: "melee", reach: num(single[1]) };
  if (single) return { ...obj, kind: "ranged", rangeNormal: num(single[1]), rangeLong: null };
  return { ...obj, kind: "melee" };
}

export const AttackSchema = z.preprocess(migrateAttackRange, z.object({
  id,
  name: text(120),
  ability: abilityKey.default("str"),
  proficient: z.boolean().default(true),
  /** Bonus extra al tiro per colpire (es. arma +1). */
  toHitBonus: int(-20, 20, 0),
  /** Formula dei dadi di danno, senza modificatore (es. "1d8"). */
  damage: z.string().max(60).default("1d6"),
  /** Aggiunge il modificatore di caratteristica ai danni. */
  addAbilityToDamage: z.boolean().default(true),
  damageBonus: int(-20, 20, 0),
  damageType: text(40),
  mastery: z.enum(WEAPON_MASTERIES.map((m) => m.key) as [string, ...string[]]).nullable().default(null),
  /** Testo libero delle versioni precedenti (non più modificabile). */
  range: text(40),
  /** Mischia (portata) o a distanza (gittata normale/lunga), in metri. */
  kind: z.enum(["melee", "ranged"]).default("melee"),
  reach: metres(1.5),
  rangeNormal: metres(null),
  rangeLong: metres(null),
  /** Attacco ad area con tiro salvezza (es. Soffio): niente tiro per colpire. */
  area: AreaSpecSchema.nullable().default(null),
  notes: text(500),
}));

export const SpellSchema = z.object({
  id,
  name: text(120),
  level: int(0, 9, 0),
  prepared: z.boolean().default(true),
  /** Classe che lancia l'incantesimo (id della voce in classes). */
  classId: z.string().max(64).nullable().default(null),
  concentration: z.boolean().default(false),
  ritual: z.boolean().default(false),
  /** Incantesimo ad area con tiro salvezza (es. Palla di Fuoco). */
  area: AreaSpecSchema.nullable().default(null),
  /** Incantesimo su bersagli scelti (attacco, TS, colpo sicuro, cura). */
  effect: SpellEffectSchema.nullable().default(null),
  /** Voce del compendio: "srd:fireball" o "camp:<uuid>" (per la descrizione). */
  ref: z.string().max(80).nullable().default(null),
  /** Tempo di lancio, gittata, componenti e durata in breve. */
  info: text(400),
  notes: text(1000),
});

export const ResourceSchema = z.object({
  id,
  name: text(80),
  max: int(0, 99, 1),
  used: int(0, 99, 0),
  recharge: z.enum(["short", "long", "none"]).default("long"),
});

export const InventoryItemSchema = z.object({
  id,
  name: text(120),
  quantity: int(0, 9999, 1),
  equipped: z.boolean().default(false),
  /** Oggetto della campagna collegato (tabella items). */
  itemId: z.uuid().nullable().default(null),
  notes: text(500),
});

export const SheetSchema = z.object({
  schema_version: z.literal(SHEET_SCHEMA_VERSION).default(SHEET_SCHEMA_VERSION),

  /** Punteggi base (prima degli aumenti del background). */
  abilities: abilityMap(10, 1, 30),
  /** Aumenti delle caratteristiche dal background (2024: +2/+1 o +1/+1/+1). */
  backgroundBonus: abilityMap(0, 0, 3),
  /** Altri aumenti (talenti, aumenti di livello, oggetti). */
  otherBonus: abilityMap(0, -10, 10),

  species: text(80),
  background: z
    .object({
      name: text(80),
      originFeat: text(120),
    })
    .prefault({}),

  classes: z.array(ClassEntrySchema).max(12).default([]),
  feats: z.array(FeatSchema).max(60).default([]),

  proficiencies: z
    .object({
      saves: z.array(abilityKey).max(6).default([]),
      skills: z.partialRecord(z.enum(SKILL_KEYS), z.union([z.literal(0), z.literal(0.5), z.literal(1), z.literal(2)])).default({}),
      weapons: text(500),
      armor: text(500),
      tools: text(500),
      languages: text(500),
    })
    .prefault({}),
  /** Armi di cui il personaggio ha la maestria. */
  weaponMasteries: z.array(z.string().max(80)).max(20).default([]),

  attacks: z.array(AttackSchema).max(40).default([]),
  /** Attacchi con una sola Azione di Attacco (Attacco Extra). */
  attacksPerAction: int(1, 4, 1),

  spellcasting: z
    .object({
      /** Slot usati per livello 1-9. */
      slotsUsed: z.array(int(0, 20, 0)).length(9).default([0, 0, 0, 0, 0, 0, 0, 0, 0]),
      /** Slot massimi impostati a mano (null = calcolati). */
      slotsOverride: z.array(z.number().int().min(0).max(20).nullable()).length(9).nullable().default(null),
      pactUsed: int(0, 10, 0),
      spells: z.array(SpellSchema).max(300).default([]),
    })
    .prefault({}),

  resources: z.array(ResourceSchema).max(40).default([]),

  inventory: z.array(InventoryItemSchema).max(300).default([]),
  coins: z
    .object({
      pp: int(0, 9_999_999, 0),
      gp: int(0, 9_999_999, 0),
      ep: int(0, 9_999_999, 0),
      sp: int(0, 9_999_999, 0),
      cp: int(0, 9_999_999, 0),
    })
    .prefault({}),

  /** Bonus vario all'iniziativa (es. talento Allerta: + bonus di competenza). */
  initiativeBonus: int(-20, 20, 0),

  /** Valori calcolati sovrascritti a mano (null = automatico). */
  overrides: z
    .object({
      proficiencyBonus: optionalNumber,
      initiative: optionalNumber,
      passivePerception: optionalNumber,
      spellSaveDc: optionalNumber,
      spellAttack: optionalNumber,
      saves: z.partialRecord(abilityKey, z.number().int().min(-99).max(99)).default({}),
      skills: z.partialRecord(z.enum(SKILL_KEYS), z.number().int().min(-99).max(99)).default({}),
    })
    .prefault({}),

  traits: longText(),
  features: longText(),
  notes: longText(),
});

export type Sheet = z.infer<typeof SheetSchema>;
export type ClassEntry = z.infer<typeof ClassEntrySchema>;
export type Attack = z.infer<typeof AttackSchema>;
export type Spell = z.infer<typeof SpellSchema>;
export type Resource = z.infer<typeof ResourceSchema>;
export type InventoryItem = z.infer<typeof InventoryItemSchema>;
export type Feat = z.infer<typeof FeatSchema>;

/** Elementi delle liste della scheda (identificati da id, non da indice). */
export const LIST_SCHEMAS = {
  classes: ClassEntrySchema,
  feats: FeatSchema,
  attacks: AttackSchema,
  resources: ResourceSchema,
  inventory: InventoryItemSchema,
  "spellcasting.spells": SpellSchema,
} as const;
export type SheetList = keyof typeof LIST_SCHEMAS;

export function emptySheet(): Sheet {
  return SheetSchema.parse({});
}

/** Dati "vecchi" del personaggio, usati per creare la prima scheda. */
export interface LegacyCharacter {
  race: string | null;
  class: string | null;
  level: number | null;
}

/** Nuova voce di classe con i valori predefiniti della classe SRD (se riconosciuta). */
export function newClassEntry(idValue: string, name: string, level = 1): ClassEntry {
  const info = matchClass(name) ?? classInfo(name);
  return ClassEntrySchema.parse({
    id: idValue,
    key: info?.key ?? null,
    name: info?.label ?? name,
    level: Math.min(20, Math.max(1, level)),
    hitDie: info?.hitDie ?? 8,
    caster: info?.caster ?? "none",
    spellAbility: info?.spellAbility ?? null,
  });
}

/**
 * Legge la scheda salvata. Tollera documenti incompleti o di versioni
 * precedenti: ogni campo non valido torna al valore predefinito invece di
 * rendere illeggibile l'intera scheda.
 */
export function readSheet(raw: unknown, legacy?: LegacyCharacter): Sheet {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

  if (!("schema_version" in obj) && legacy) {
    // Prima apertura: parte dai campi del vecchio modulo personaggio.
    const sheet = emptySheet();
    sheet.species = legacy.race ?? "";
    if (legacy.class) {
      const entry = newClassEntry("c1", legacy.class, legacy.level ?? 1);
      sheet.classes = [entry];
      const info = classInfo(entry.key);
      if (info) sheet.proficiencies.saves = [...info.saves];
    }
    return sheet;
  }

  const full = SheetSchema.safeParse(obj);
  if (full.success) return full.data;

  const shape = SheetSchema.shape;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
    const field = shape[key].safeParse(obj[key]);
    if (field.success) {
      out[key] = field.data;
      continue;
    }
    // Liste: si salvano le voci valide invece di perderle tutte.
    const itemSchema = (LIST_SCHEMAS as Record<string, z.ZodType>)[key];
    const value = obj[key];
    out[key] =
      itemSchema && Array.isArray(value)
        ? value.flatMap((v) => {
            const r = itemSchema.safeParse(v);
            return r.success ? [r.data] : [];
          })
        : shape[key].parse(undefined);
  }
  return out as Sheet;
}
