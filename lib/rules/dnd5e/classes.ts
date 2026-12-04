// Classi SRD 5.2 (D&D 2024): solo i dati che servono ai calcoli della scheda.

import type { Ability } from "./core";

/** Come la classe contribuisce agli slot incantesimo (tabella del multiclasse 2024). */
export type CasterType = "none" | "full" | "half" | "third" | "pact";

export interface ClassInfo {
  key: string;
  label: string;
  hitDie: 6 | 8 | 10 | 12;
  saves: [Ability, Ability];
  caster: CasterType;
  spellAbility: Ability | null;
}

export const CLASSES: ClassInfo[] = [
  { key: "barbarian", label: "Barbaro", hitDie: 12, saves: ["str", "con"], caster: "none", spellAbility: null },
  { key: "bard", label: "Bardo", hitDie: 8, saves: ["dex", "cha"], caster: "full", spellAbility: "cha" },
  { key: "cleric", label: "Chierico", hitDie: 8, saves: ["wis", "cha"], caster: "full", spellAbility: "wis" },
  { key: "druid", label: "Druido", hitDie: 8, saves: ["int", "wis"], caster: "full", spellAbility: "wis" },
  { key: "fighter", label: "Guerriero", hitDie: 10, saves: ["str", "con"], caster: "none", spellAbility: null },
  { key: "monk", label: "Monaco", hitDie: 8, saves: ["str", "dex"], caster: "none", spellAbility: null },
  { key: "paladin", label: "Paladino", hitDie: 10, saves: ["wis", "cha"], caster: "half", spellAbility: "cha" },
  { key: "ranger", label: "Ranger", hitDie: 10, saves: ["str", "dex"], caster: "half", spellAbility: "wis" },
  { key: "rogue", label: "Ladro", hitDie: 8, saves: ["dex", "int"], caster: "none", spellAbility: null },
  { key: "sorcerer", label: "Stregone", hitDie: 6, saves: ["con", "cha"], caster: "full", spellAbility: "cha" },
  { key: "warlock", label: "Warlock", hitDie: 8, saves: ["wis", "cha"], caster: "pact", spellAbility: "cha" },
  { key: "wizard", label: "Mago", hitDie: 6, saves: ["int", "wis"], caster: "full", spellAbility: "int" },
];

export function classInfo(key: string | null | undefined): ClassInfo | undefined {
  return CLASSES.find((c) => c.key === key);
}

/** Riconosce una classe SRD dal nome libero (es. "mago", "Wizard"). */
export function matchClass(name: string | null | undefined): ClassInfo | undefined {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return undefined;
  return CLASSES.find((c) => c.label.toLowerCase() === n || c.key === n);
}

export const CASTER_LABEL: Record<CasterType, string> = {
  none: "Nessuno",
  full: "Completo",
  half: "Metà (Paladino, Ranger)",
  third: "Un terzo (Cavaliere mistico, Mistificatore arcano)",
  pact: "Magia del patto (Warlock)",
};
