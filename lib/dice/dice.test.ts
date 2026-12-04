import { describe, expect, it } from "vitest";
import { criticalFormula, d20Formula, manualRoll, parseFormula, roll, formatFormula, type Rng } from "./index";

/** Generatore deterministico: restituisce i valori indicati, in ordine. */
function seq(...values: number[]): Rng {
  let i = 0;
  return (sides) => {
    const v = values[i++ % values.length];
    if (v < 1 || v > sides) throw new Error(`valore ${v} fuori da d${sides}`);
    return v;
  };
}

describe("parser", () => {
  it("formule valide", () => {
    expect(formatFormula(parseFormula("1d20 + 5"))).toBe("1d20+5");
    expect(formatFormula(parseFormula("2d6+1d8+3"))).toBe("2d6+1d8+3");
    expect(formatFormula(parseFormula("4d6kh3"))).toBe("4d6kh3");
    expect(formatFormula(parseFormula("d8-1"))).toBe("1d8-1");
    expect(formatFormula(parseFormula("D%"))).toBe("1d100");
    expect(formatFormula(parseFormula("3"))).toBe("3");
  });

  it("formule non valide", () => {
    for (const f of ["", "1d", "d1", "1d20++2", "abc", "1d20kh3", "200d6", "1d6*2", "0d6"]) {
      expect(() => parseFormula(f), f).toThrow();
    }
  });
});

describe("tiri", () => {
  it("somma dadi e costanti", () => {
    const r = roll("2d6+1d8+3", seq(4, 5, 7));
    expect(r.total).toBe(19);
    expect(r.natural).toBeNull();
  });

  it("tieni i più alti (4d6kh3)", () => {
    const r = roll("4d6kh3", seq(1, 6, 3, 5));
    expect(r.total).toBe(14);
    expect(r.terms[0].dice.filter((d) => d.dropped).map((d) => d.value)).toEqual([1]);
  });

  it("vantaggio, svantaggio e critici", () => {
    const adv = roll(d20Formula(5, "advantage"), seq(7, 20));
    expect(adv.total).toBe(25);
    expect(adv.natural).toBe(20);
    expect(adv.critical).toBe("success");
    const dis = roll(d20Formula(5, "disadvantage"), seq(7, 1));
    expect(dis.total).toBe(6);
    expect(dis.critical).toBe("fail");
    expect(d20Formula(-2)).toBe("1d20-2");
    expect(d20Formula(0)).toBe("1d20");
  });

  it("dadi fisici: si aggiunge solo il modificatore", () => {
    const r = manualRoll("1d20+4", 17);
    expect(r.total).toBe(21);
    expect(r.natural).toBe(17);
    expect(r.manual).toBe(true);
    expect(manualRoll("1d20+4", 20).critical).toBe("success");
    expect(manualRoll("2d6+3", 9).total).toBe(12);
    expect(() => manualRoll("1d20", 21)).toThrow();
    expect(() => manualRoll("2d6", 1)).toThrow();
  });

  it("colpo critico: dadi raddoppiati, modificatore no", () => {
    expect(criticalFormula("1d8+3")).toBe("2d8+3");
    expect(criticalFormula("2d6+1d4+2")).toBe("4d6+2d4+2");
  });
});
