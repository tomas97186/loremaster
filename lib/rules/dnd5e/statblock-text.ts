// Tiri dentro il testo di un blocco statistiche: "Melee Attack Roll: +4",
// "5 (1d6 + 2) Slashing damage", "+12 to hit", "DC 21". Funziona sia con il
// testo SRD (inglese) sia con testo homebrew in italiano ("+5 al tiro per colpire").

import { DiceError, formatFormula, parseFormula } from "@/lib/dice";

export type TextSegment =
  | { type: "text"; text: string }
  /** Tiro per colpire: 1d20 + bonus. */
  | { type: "hit"; text: string; bonus: number }
  /** Danni o altri dadi: formula già normalizzata (es. "1d6+2"). */
  | { type: "dice"; text: string; formula: string }
  /** Classe Difficoltà: solo evidenziata (il tiro è del bersaglio). */
  | { type: "dc"; text: string; dc: number };

const MINUS = /[−–]/g;

/** Formula di dadi valida (accetta spazi e il segno meno tipografico), altrimenti null. */
export function normalizeDice(src: string): string | null {
  try {
    const parsed = parseFormula(src.replace(MINUS, "-"));
    if (!parsed.terms.some((t) => t.type === "dice")) return null;
    return formatFormula(parsed);
  } catch (err) {
    if (err instanceof DiceError) return null;
    throw err;
  }
}

// Ordine delle alternative: prima le forme più lunghe. Gruppi di cattura:
// 1-2 "Attack Roll: +4", 3 "+12 to hit", 4 "5 (1d6 + 2)", 5 dadi nudi, 6 CD.
const PATTERN = new RegExp(
  [
    // "Attack Roll: +4" / "Tiro per colpire: +4"
    String.raw`((?:Attack Roll|[Tt]iro (?:per colpire|d'attacco)):\s*)([+\-−]\d+)`,
    // "+12 to hit" / "+5 al tiro per colpire" / "+5 per colpire"
    String.raw`([+\-−]\d+)(?=\s+(?:to hit|al tiro per colpire|per colpire))`,
    // "5 (1d6 + 2)": la formula tra parentesi
    String.raw`\d+\s*\((\s*\d*d\d+(?:\s*[+\-−]\s*\d+(?:d\d+)?)*\s*)\)`,
    // dadi "nudi": "1d6 + 2", "2d8"
    String.raw`(?<![\w(])(\d*d\d+(?:\s*[+\-−]\s*\d+(?:d\d+)?)*)(?![\w)])`,
    // "DC 15" / "CD 15"
    String.raw`\b(?:DC|CD)\s+(\d+)`,
  ].join("|"),
  "g",
);

export function parseRollText(src: string): TextSegment[] {
  const out: TextSegment[] = [];
  let last = 0;
  const push = (seg: TextSegment) => {
    const prev = out[out.length - 1];
    if (seg.type === "text" && prev?.type === "text") prev.text += seg.text;
    else out.push(seg);
  };

  for (const m of src.matchAll(PATTERN)) {
    const start = m.index!;
    if (start > last) push({ type: "text", text: src.slice(last, start) });
    const whole = m[0];

    if (m[2] !== undefined) {
      push({ type: "text", text: m[1] });
      push({ type: "hit", text: m[2], bonus: Number(m[2].replace(MINUS, "-")) });
    } else if (m[3] !== undefined) {
      push({ type: "hit", text: whole, bonus: Number(m[3].replace(MINUS, "-")) });
    } else if (m[4] !== undefined || m[5] !== undefined) {
      const formula = normalizeDice(m[4] ?? m[5]);
      push(formula ? { type: "dice", text: whole, formula } : { type: "text", text: whole });
    } else if (m[6] !== undefined) {
      push({ type: "dc", text: whole, dc: Number(m[6]) });
    } else {
      push({ type: "text", text: whole });
    }
    last = start + whole.length;
  }
  if (last < src.length) push({ type: "text", text: src.slice(last) });
  return out;
}

/** "Fire Breath (Recharge 5–6)" → 5 (si ricarica con 5 o 6 su un d6). */
export function rechargeThreshold(name: string): number | null {
  const m = /\((?:Recharge|Ricarica)\s+(\d)(?:\s*[–\-−]\s*6)?\)/i.exec(name);
  return m ? Number(m[1]) : null;
}
