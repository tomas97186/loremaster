// Regole di base D&D 2024 (SRD 5.2, CC-BY-4.0: vedi lib/rules/dnd5e/LICENSE.md).
// Modulo puro: niente React né DB.

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_LABEL: Record<Ability, { short: string; long: string }> = {
  str: { short: "FOR", long: "Forza" },
  dex: { short: "DES", long: "Destrezza" },
  con: { short: "COS", long: "Costituzione" },
  int: { short: "INT", long: "Intelligenza" },
  wis: { short: "SAG", long: "Saggezza" },
  cha: { short: "CAR", long: "Carisma" },
};

export const SKILLS = [
  { key: "acrobatics", label: "Acrobazia", ability: "dex" },
  { key: "animal_handling", label: "Addestrare animali", ability: "wis" },
  { key: "arcana", label: "Arcano", ability: "int" },
  { key: "athletics", label: "Atletica", ability: "str" },
  { key: "deception", label: "Inganno", ability: "cha" },
  { key: "history", label: "Storia", ability: "int" },
  { key: "insight", label: "Intuizione", ability: "wis" },
  { key: "intimidation", label: "Intimidire", ability: "cha" },
  { key: "investigation", label: "Indagare", ability: "int" },
  { key: "medicine", label: "Medicina", ability: "wis" },
  { key: "nature", label: "Natura", ability: "int" },
  { key: "perception", label: "Percezione", ability: "wis" },
  { key: "performance", label: "Intrattenere", ability: "cha" },
  { key: "persuasion", label: "Persuasione", ability: "cha" },
  { key: "religion", label: "Religione", ability: "int" },
  { key: "sleight_of_hand", label: "Rapidità di mano", ability: "dex" },
  { key: "stealth", label: "Furtività", ability: "dex" },
  { key: "survival", label: "Sopravvivenza", ability: "wis" },
] as const satisfies readonly { key: string; label: string; ability: Ability }[];

export type Skill = (typeof SKILLS)[number]["key"];
export const SKILL_KEYS = SKILLS.map((s) => s.key) as unknown as readonly [Skill, ...Skill[]];

/** Competenza in un'abilità: nessuna, mezza (es. Factotum), piena, maestria. */
export type ProficiencyLevel = 0 | 0.5 | 1 | 2;

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/** Bonus di competenza dal livello totale del personaggio (1-4 → +2, 5-8 → +3, …). */
export function proficiencyBonus(totalLevel: number): number {
  const level = Math.min(20, Math.max(1, Math.floor(totalLevel) || 1));
  return 2 + Math.floor((level - 1) / 4);
}

/** Indebolimento 2024: −2 per livello ai tiri di d20. */
export function exhaustionD20Penalty(level: number): number {
  return 2 * clampExhaustion(level);
}

/** Indebolimento 2024: −5 ft (una casella) di velocità per livello. */
export function exhaustionSpeedPenaltyCells(level: number): number {
  return clampExhaustion(level);
}

export function clampExhaustion(level: number): number {
  return Math.min(6, Math.max(0, Math.floor(level) || 0));
}

export function formatModifier(n: number): string {
  return n >= 0 ? `+${n}` : `−${Math.abs(n)}`;
}

export const CONDITIONS = [
  { key: "blinded", label: "Accecato" },
  { key: "charmed", label: "Affascinato" },
  { key: "deafened", label: "Assordato" },
  { key: "frightened", label: "Spaventato" },
  { key: "grappled", label: "Afferrato" },
  { key: "incapacitated", label: "Incapacitato" },
  { key: "invisible", label: "Invisibile" },
  { key: "paralyzed", label: "Paralizzato" },
  { key: "petrified", label: "Pietrificato" },
  { key: "poisoned", label: "Avvelenato" },
  { key: "prone", label: "Prono" },
  { key: "restrained", label: "Trattenuto" },
  { key: "stunned", label: "Stordito" },
  { key: "unconscious", label: "Privo di sensi" },
] as const;

export type Condition = (typeof CONDITIONS)[number]["key"];
export const CONDITION_KEYS = CONDITIONS.map((c) => c.key) as unknown as readonly [Condition, ...Condition[]];

export function conditionLabel(key: string): string {
  return CONDITIONS.find((c) => c.key === key)?.label ?? key;
}

/** Proprietà di maestria delle armi (2024). */
export const WEAPON_MASTERIES = [
  { key: "cleave", label: "Fendere (Cleave)" },
  { key: "graze", label: "Sfiorare (Graze)" },
  { key: "nick", label: "Colpo rapido (Nick)" },
  { key: "push", label: "Spingere (Push)" },
  { key: "sap", label: "Indebolire (Sap)" },
  { key: "slow", label: "Rallentare (Slow)" },
  { key: "topple", label: "Rovesciare (Topple)" },
  { key: "vex", label: "Irritare (Vex)" },
] as const;

export type WeaponMastery = (typeof WEAPON_MASTERIES)[number]["key"];

export const DAMAGE_TYPES = [
  "contundente",
  "perforante",
  "tagliente",
  "acido",
  "freddo",
  "fuoco",
  "forza",
  "fulmine",
  "necrotico",
  "veleno",
  "psichico",
  "radioso",
  "tuono",
] as const;
