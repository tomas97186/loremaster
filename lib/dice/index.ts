// Dadi: parser di formule e tiri. Modulo puro (niente React né DB).
//
// Sintassi supportata (spazi ignorati, maiuscole/minuscole indifferenti):
//   1d20+5   2d6+1d8+3   4d6kh3   2d20kl1-1   d8   d%   3
// kh/kl = tieni i più alti/bassi, dh/dl = scarta i più alti/bassi.

export type Keep = { mode: "kh" | "kl" | "dh" | "dl"; n: number };

export interface DiceTerm {
  type: "dice";
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: Keep;
}

export interface ConstTerm {
  type: "const";
  sign: 1 | -1;
  value: number;
}

export type Term = DiceTerm | ConstTerm;

export interface ParsedFormula {
  terms: Term[];
}

export const MAX_DICE = 100;
export const MAX_SIDES = 1000;

export class DiceError extends Error {}

const TERM = /^(\d*)d(\d+|%)(?:(kh|kl|dh|dl)(\d+))?$/;

export function parseFormula(input: string): ParsedFormula {
  const src = input.toLowerCase().replace(/\s+/g, "");
  if (!src) throw new DiceError("Formula vuota.");
  if (src.length > 120) throw new DiceError("Formula troppo lunga.");
  if (!/^[+-]?[0-9d%khl]+([+-][0-9d%khl]+)*$/.test(src)) throw new DiceError(`Formula non valida: ${input}`);

  const terms: Term[] = [];
  let totalDice = 0;
  for (const m of src.matchAll(/([+-]?)([^+-]+)/g)) {
    const sign: 1 | -1 = m[1] === "-" ? -1 : 1;
    const body = m[2];
    if (/^\d+$/.test(body)) {
      terms.push({ type: "const", sign, value: Number(body) });
      continue;
    }
    const d = TERM.exec(body);
    if (!d) throw new DiceError(`Termine non valido: ${body}`);
    const count = d[1] === "" ? 1 : Number(d[1]);
    const sides = d[2] === "%" ? 100 : Number(d[2]);
    if (count < 1) throw new DiceError("Serve almeno un dado.");
    if (sides < 2 || sides > MAX_SIDES) throw new DiceError(`Dado non valido: d${sides}`);
    totalDice += count;
    if (totalDice > MAX_DICE) throw new DiceError(`Massimo ${MAX_DICE} dadi per tiro.`);
    const term: DiceTerm = { type: "dice", sign, count, sides };
    if (d[3]) {
      const n = Number(d[4]);
      if (n < 1 || n > count) throw new DiceError(`${d[3]}${n} non valido con ${count} dadi.`);
      term.keep = { mode: d[3] as Keep["mode"], n };
    }
    terms.push(term);
  }
  return { terms };
}

/** Riscrive la formula in forma canonica (es. "1d20 + 5" → "1d20+5"). */
export function formatFormula(f: ParsedFormula): string {
  return f.terms
    .map((t, i) => {
      const sign = t.sign < 0 ? "-" : i === 0 ? "" : "+";
      if (t.type === "const") return `${sign}${t.value}`;
      return `${sign}${t.count}d${t.sides}${t.keep ? `${t.keep.mode}${t.keep.n}` : ""}`;
    })
    .join("");
}

/** Somma dei soli termini costanti (il "modificatore" della formula). */
export function constantPart(f: ParsedFormula): number {
  return f.terms.reduce((s, t) => (t.type === "const" ? s + t.sign * t.value : s), 0);
}

/** Generatore: restituisce un intero in [1, sides]. */
export type Rng = (sides: number) => number;

export interface DieResult {
  sides: number;
  value: number;
  /** Scartato da kh/kl/dh/dl. */
  dropped: boolean;
}

export interface TermResult {
  formula: string;
  sign: 1 | -1;
  dice: DieResult[];
  subtotal: number;
}

export interface RollResult {
  formula: string;
  total: number;
  terms: TermResult[];
  /** Per i tiri di d20 singolo (anche con vantaggio): il valore naturale tenuto. */
  natural: number | null;
  critical: "success" | "fail" | null;
  /** Inserito a mano ("ho tirato __") invece che generato dal server. */
  manual: boolean;
}

function keptIndexes(values: number[], keep?: Keep): Set<number> {
  const idx = values.map((v, i) => ({ v, i }));
  if (!keep) return new Set(idx.map((x) => x.i));
  const asc = [...idx].sort((a, b) => a.v - b.v || a.i - b.i);
  const desc = [...idx].sort((a, b) => b.v - a.v || a.i - b.i);
  let kept: { i: number }[];
  switch (keep.mode) {
    case "kh":
      kept = desc.slice(0, keep.n);
      break;
    case "kl":
      kept = asc.slice(0, keep.n);
      break;
    case "dh":
      kept = asc.slice(0, values.length - keep.n);
      break;
    case "dl":
      kept = desc.slice(0, values.length - keep.n);
      break;
  }
  return new Set(kept.map((x) => x.i));
}

function naturalD20(terms: TermResult[], parsed: ParsedFormula): number | null {
  const diceTerms = parsed.terms.filter((t): t is DiceTerm => t.type === "dice");
  if (diceTerms.length !== 1 || diceTerms[0].sides !== 20 || diceTerms[0].sign < 0) return null;
  const t = diceTerms[0];
  const keptCount = t.keep ? (t.keep.mode === "kh" || t.keep.mode === "kl" ? t.keep.n : t.count - t.keep.n) : t.count;
  if (keptCount !== 1) return null;
  const res = terms.find((r) => r.dice.length > 0);
  return res?.dice.find((d) => !d.dropped)?.value ?? null;
}

export function evaluate(parsed: ParsedFormula, rng: Rng): RollResult {
  const terms: TermResult[] = parsed.terms.map((t) => {
    if (t.type === "const") {
      return { formula: String(t.value), sign: t.sign, dice: [], subtotal: t.sign * t.value };
    }
    const values = Array.from({ length: t.count }, () => rng(t.sides));
    const kept = keptIndexes(values, t.keep);
    const dice = values.map((value, i) => ({ sides: t.sides, value, dropped: !kept.has(i) }));
    const sum = dice.reduce((s, d) => (d.dropped ? s : s + d.value), 0);
    return {
      formula: `${t.count}d${t.sides}${t.keep ? `${t.keep.mode}${t.keep.n}` : ""}`,
      sign: t.sign,
      dice,
      subtotal: t.sign * sum,
    };
  });
  const natural = naturalD20(terms, parsed);
  return {
    formula: formatFormula(parsed),
    total: terms.reduce((s, t) => s + t.subtotal, 0),
    terms,
    natural,
    critical: natural === 20 ? "success" : natural === 1 ? "fail" : null,
    manual: false,
  };
}

export function roll(formula: string, rng: Rng): RollResult {
  return evaluate(parseFormula(formula), rng);
}

/**
 * Tiro fatto con i dadi fisici: il giocatore indica il risultato dei dadi,
 * l'app aggiunge i termini costanti della formula.
 */
export function manualRoll(formula: string, diceValue: number): RollResult {
  const parsed = parseFormula(formula);
  const dice = parsed.terms.filter((t): t is DiceTerm => t.type === "dice");
  if (!Number.isInteger(diceValue)) throw new DiceError("Inserisci un numero intero.");
  if (dice.length > 0) {
    const min = dice.reduce((s, t) => s + t.sign * (t.sign > 0 ? keptCount(t) : keptCount(t) * t.sides), 0);
    const max = dice.reduce((s, t) => s + t.sign * (t.sign > 0 ? keptCount(t) * t.sides : keptCount(t)), 0);
    if (diceValue < min || diceValue > max) throw new DiceError(`Con ${formatFormula({ terms: dice })} il risultato va da ${min} a ${max}.`);
  }
  const constant = constantPart(parsed);
  const single20 = dice.length === 1 && dice[0].sides === 20 && keptCount(dice[0]) === 1;
  const natural = single20 ? diceValue : null;
  return {
    formula: formatFormula(parsed),
    total: diceValue + constant,
    terms: [
      { formula: formatFormula({ terms: dice }) || "0", sign: 1, dice: [], subtotal: diceValue },
      ...(constant ? [{ formula: String(Math.abs(constant)), sign: (constant < 0 ? -1 : 1) as 1 | -1, dice: [], subtotal: constant }] : []),
    ],
    natural,
    critical: natural === 20 ? "success" : natural === 1 ? "fail" : null,
    manual: true,
  };
}

function keptCount(t: DiceTerm) {
  if (!t.keep) return t.count;
  return t.keep.mode === "kh" || t.keep.mode === "kl" ? t.keep.n : t.count - t.keep.n;
}

export type RollMode = "normal" | "advantage" | "disadvantage";

/** Formula di una prova d20 con modificatore, vantaggio o svantaggio. */
export function d20Formula(modifier: number, mode: RollMode = "normal"): string {
  const die = mode === "advantage" ? "2d20kh1" : mode === "disadvantage" ? "2d20kl1" : "1d20";
  return modifier === 0 ? die : `${die}${modifier > 0 ? "+" : "-"}${Math.abs(modifier)}`;
}

/** Raddoppia i dadi di una formula di danno (colpo critico). */
export function criticalFormula(formula: string): string {
  const parsed = parseFormula(formula);
  return formatFormula({
    terms: parsed.terms.map((t) => (t.type === "dice" ? { ...t, count: t.count * 2, keep: undefined } : t)),
  });
}
