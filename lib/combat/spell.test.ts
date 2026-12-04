import { describe, expect, it } from "vitest";
import { checkDistribution, hitsFormula, spellCount, spellUnitFormula } from "./spell";
import { areaDamageFormula, scaleFormula } from "./area";

const missile = { kind: "auto" as const, level: 1, count: 3, countUpcast: 1, damage: "1d4+1", upcastDice: "" };
const ray = { kind: "attack" as const, level: 2, count: 3, countUpcast: 1, damage: "2d6", upcastDice: "" };
const hold = { kind: "save" as const, level: 2, count: 1, countUpcast: 1, damage: "", upcastDice: "" };
const heal = { kind: "heal" as const, level: 6, count: 1, countUpcast: 0, damage: "70", upcastDice: "10" };

describe("incantesimi su bersagli", () => {
  it("dardi e raggi in più con lo slot superiore", () => {
    expect(spellCount(missile, 1)).toBe(3);
    expect(spellCount(missile, 3)).toBe(5);
    expect(spellCount(ray, 4)).toBe(5);
    expect(spellCount(hold, 2)).toBe(1);
    expect(spellCount(hold, 4)).toBe(3);
  });

  it("più dardi sullo stesso bersaglio: dadi e costanti moltiplicati", () => {
    expect(hitsFormula("1d4+1", 1)).toBe("1d4+1");
    expect(hitsFormula("1d4+1", 3)).toBe("3d4+3");
    expect(scaleFormula("10", 2)).toBe("20");
  });

  it("formule a livello superiore, anche con valori fissi", () => {
    expect(spellUnitFormula(heal, 6)).toBe("70");
    expect(spellUnitFormula(heal, 8)).toBe("70+20");
    expect(spellUnitFormula(hold, 3)).toBe("");
    expect(areaDamageFormula({ damage: "8d6", upcastDice: "1d6", levelsAbove: 2 })).toBe("8d6+2d6");
  });

  it("distribuzione: raggi e dardi tutti assegnati, TS su bersagli distinti", () => {
    expect(checkDistribution(missile, 1, [{ id: "a", count: 2 }, { id: "b", count: 1 }])).toBeNull();
    expect(checkDistribution(missile, 1, [{ id: "a", count: 2 }])).toMatch(/2\/3/);
    expect(checkDistribution(ray, 2, [{ id: "a", count: 3 }])).toBeNull();
    expect(checkDistribution(hold, 3, [{ id: "a", count: 1 }, { id: "b", count: 1 }])).toBeNull();
    expect(checkDistribution(hold, 2, [{ id: "a", count: 1 }, { id: "b", count: 1 }])).toMatch(/Al massimo 1/);
    expect(checkDistribution(hold, 3, [{ id: "a", count: 2 }])).toMatch(/Un solo/);
    expect(checkDistribution(hold, 3, [])).toMatch(/almeno/);
    expect(checkDistribution(hold, 3, [{ id: "a", count: 1 }, { id: "a", count: 1 }])).toMatch(/ripetuto/);
  });
});
