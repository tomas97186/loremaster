// Regole pure degli incantesimi su bersagli scelti (Fase F): quanti raggi,
// dardi o bersagli a un dato slot, formule dei danni e controllo della
// distribuzione scelta dal giocatore. Usate dal telefono e dal server.

import { areaDamageFormula, scaleFormula } from "./area";
import type { MySpellOption } from "./types";

type Opt = Pick<MySpellOption, "kind" | "level" | "count" | "countUpcast" | "damage" | "upcastDice">;

/** Livelli di slot sopra quello dell'incantesimo (0 per i trucchetti). */
export function levelsAbove(opt: Pick<MySpellOption, "level">, slotLevel: number | null) {
  return opt.level > 0 && slotLevel ? Math.max(0, slotLevel - opt.level) : 0;
}

/** Raggi o dardi (attacco, colpo sicuro) oppure bersagli massimi (TS, cura). */
export function spellCount(opt: Opt, slotLevel: number | null) {
  return opt.count + opt.countUpcast * levelsAbove(opt, slotLevel);
}

/** Danni (o cure) per raggio, dardo o bersaglio; "" = nessun danno. */
export function spellUnitFormula(opt: Opt, slotLevel: number | null) {
  if (!opt.damage.trim()) return "";
  return areaDamageFormula({ damage: opt.damage, upcastDice: opt.upcastDice, levelsAbove: levelsAbove(opt, slotLevel) });
}

/** Formula per un bersaglio colpito da `hits` dardi (colpo sicuro): "1d4+1" ×2 → "2d4+2". */
export function hitsFormula(unit: string, hits: number) {
  return hits > 1 ? scaleFormula(unit, hits) : unit;
}

/** I raggi e i dardi si possono concentrare su un bersaglio; TS e cure colpiscono bersagli diversi. */
export function allowsRepeats(kind: MySpellOption["kind"]) {
  return kind === "attack" || kind === "auto";
}

/**
 * Controlla la distribuzione scelta: `null` se va bene, altrimenti il motivo.
 * Raggi e dardi vanno assegnati tutti; TS e cure da 1 al massimo dei bersagli.
 */
export function checkDistribution(opt: Opt, slotLevel: number | null, picks: { id: string; count: number }[]): string | null {
  const max = spellCount(opt, slotLevel);
  if (picks.length === 0) return "Scegli almeno un bersaglio.";
  if (new Set(picks.map((p) => p.id)).size !== picks.length) return "Bersaglio ripetuto.";
  if (picks.some((p) => !Number.isInteger(p.count) || p.count < 1)) return "Numero non valido.";
  const total = picks.reduce((s, p) => s + p.count, 0);
  if (allowsRepeats(opt.kind)) {
    if (total !== max) return `Assegna tutti i ${opt.kind === "auto" ? "dardi" : "raggi"} (${total}/${max}).`;
  } else {
    if (picks.some((p) => p.count !== 1)) return "Un solo effetto per bersaglio.";
    if (picks.length > max) return `Al massimo ${max} ${max === 1 ? "bersaglio" : "bersagli"}.`;
  }
  return null;
}

export const SPELL_KIND_LABEL: Record<MySpellOption["kind"], string> = {
  attack: "Attacco con incantesimo",
  save: "Tiro salvezza",
  auto: "Colpisce sempre",
  heal: "Cura",
};
