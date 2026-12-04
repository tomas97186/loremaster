// Slot incantesimo 2024: tabella del multiclasse e magia del patto.

import type { CasterType } from "./classes";

/** Slot per livello d'incantesimo (indice 0 = 1° livello) per livello da incantatore 1-20. */
const MULTICLASS_SLOTS: number[][] = [
  [],
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/**
 * Livello da incantatore 2024: livelli delle classi complete, metà (per eccesso)
 * dei livelli di Paladino e Ranger, un terzo (per difetto) dei livelli di
 * Cavaliere mistico e Mistificatore arcano. Vale anche per la classe singola.
 */
export function casterLevel(classes: { level: number; caster: CasterType }[]): number {
  let full = 0;
  let half = 0;
  let third = 0;
  for (const c of classes) {
    const lvl = Math.max(0, Math.floor(c.level) || 0);
    if (c.caster === "full") full += lvl;
    else if (c.caster === "half") half += lvl;
    else if (c.caster === "third") third += lvl;
  }
  return Math.min(20, full + Math.ceil(half / 2) + Math.floor(third / 3));
}

/** Slot massimi per i livelli 1-9 (sempre 9 valori). */
export function spellSlots(level: number): number[] {
  const row = MULTICLASS_SLOTS[Math.min(20, Math.max(0, Math.floor(level)))] ?? [];
  return Array.from({ length: 9 }, (_, i) => row[i] ?? 0);
}

/** Magia del patto (Warlock): numero di slot e loro livello. */
export function pactSlots(warlockLevel: number): { count: number; level: number } {
  const l = Math.min(20, Math.max(0, Math.floor(warlockLevel)));
  if (l === 0) return { count: 0, level: 0 };
  const count = l === 1 ? 1 : l <= 10 ? 2 : l <= 16 ? 3 : 4;
  const level = Math.min(5, Math.ceil(l / 2));
  return { count, level };
}
