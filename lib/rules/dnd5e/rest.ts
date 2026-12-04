// Riposi (regole 2024).

import type { Sheet } from "./sheet";
import type { HpState } from "./hp";
import { clampExhaustion } from "./core";

export interface RestTarget {
  sheet: Sheet;
  hp: HpState;
  exhaustion: number;
}

/**
 * Fine del riposo breve: si ripristinano le risorse "a riposo breve" e gli
 * slot della magia del patto. I dadi vita si spendono a parte (spendHitDie).
 */
export function shortRest(t: RestTarget): RestTarget {
  return {
    ...t,
    sheet: {
      ...t.sheet,
      resources: t.sheet.resources.map((r) => (r.recharge === "short" ? { ...r, used: 0 } : r)),
      spellcasting: { ...t.sheet.spellcasting, pactUsed: 0 },
    },
  };
}

/**
 * Riposo lungo 2024: tutti i PF e tutti i dadi vita, tutti gli slot e le
 * risorse, −1 livello d'indebolimento. I PF temporanei svaniscono.
 * Serve almeno 1 PF per iniziarlo.
 */
export function longRest(t: RestTarget): RestTarget {
  if (t.hp.current <= 0) throw new Error("Serve almeno 1 PF per fare un riposo lungo.");
  return {
    sheet: {
      ...t.sheet,
      classes: t.sheet.classes.map((c) => ({ ...c, hitDiceUsed: 0 })),
      resources: t.sheet.resources.map((r) => (r.recharge === "none" ? r : { ...r, used: 0 })),
      spellcasting: { ...t.sheet.spellcasting, slotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0], pactUsed: 0 },
    },
    hp: { ...t.hp, current: t.hp.max, temp: 0, deathSaves: { successes: 0, failures: 0 } },
    exhaustion: Math.max(0, clampExhaustion(t.exhaustion) - 1),
  };
}

/** Dado vita speso in un riposo breve: PF recuperati = tiro + mod. COS (minimo 1). */
export function hitDieHealing(roll: number, conModifier: number): number {
  return Math.max(1, roll + conModifier);
}
