import { describe, expect, it } from "vitest";
import {
  affectedTokens,
  areaCells,
  areaDamageFor,
  areaDamageFormula,
  cantripTier,
  containsPoint,
  parseAreaAction,
  placeArea,
  tokenCells,
} from "./area";
import type { MapWall } from "@/lib/db/types";

const G = 100;
const grid = { grid_size: G, grid_offset_x: 0, grid_offset_y: 0 };
const M = 1.5; // metri per casella
const tok = (id: string, col: number, row: number, size = 1) => ({ id, x: (col + size / 2) * G, y: (row + size / 2) * G, size });
const keys = (cells: { col: number; row: number }[]) => new Set(cells.map((c) => `${c.col},${c.row}`));

describe("sfera", () => {
  it("raggio 6 m (4 caselle) su un'intersezione: 4×4 caselle per quadrante, angoli esclusi", () => {
    const a = placeArea({ shape: "sphere", size: 6, width: 0, range: 45 }, null, { x: 1010, y: 990 }, grid, M);
    expect(a.origin).toEqual({ x: 1000, y: 1000 });
    const cells = keys(areaCells(a, grid));
    expect(cells.has("9,9")).toBe(true); // adiacente all'origine
    expect(cells.has("6,9")).toBe(true); // 4ª casella a sinistra
    expect(cells.has("5,9")).toBe(false); // fuori dal raggio
    expect(cells.has("6,6")).toBe(false); // angolo: coperto meno della metà
  });
  it("le creature grandi sono colpite se una sola casella è dentro", () => {
    const a = placeArea({ shape: "sphere", size: 3, width: 0, range: 45 }, null, { x: 500, y: 500 }, grid, M);
    const cells = areaCells(a, grid);
    const hit = affectedTokens(cells, [tok("big", 6, 4, 2), tok("far", 9, 9)], grid).map((t) => t.id);
    expect(hit).toEqual(["big"]);
  });
  it("un muro ferma l'effetto", () => {
    const wall: MapWall = { id: "w", a: { x: 700, y: 0 }, b: { x: 700, y: 2000 }, kind: "wall" };
    const a = placeArea({ shape: "sphere", size: 6, width: 0, range: 45 }, null, { x: 500, y: 500 }, grid, M);
    const cells = keys(areaCells(a, grid, [wall]));
    expect(cells.has("6,4")).toBe(true);
    expect(cells.has("7,4")).toBe(false);
  });
});

describe("cono e linea da chi lancia", () => {
  const caster = tok("me", 5, 5);
  it("cono di 4,5 m verso est: parte dal bordo e si allarga", () => {
    const a = placeArea({ shape: "cone", size: 4.5, width: 0, range: 0 }, caster, { x: 2000, y: 550 }, grid, M);
    expect(a.origin.x).toBeCloseTo(600);
    const cells = keys(areaCells(a, grid));
    expect(cells.has("6,5")).toBe(true);
    expect(cells.has("8,5")).toBe(true);
    expect(cells.has("8,4")).toBe(true); // a 3 caselle il cono è largo 3
    expect(cells.has("9,5")).toBe(false);
    expect(cells.has("5,5")).toBe(false); // chi lancia non è nel cono
  });
  it("linea 9 × 1,5 m", () => {
    const a = placeArea({ shape: "line", size: 9, width: 1.5, range: 0 }, caster, { x: 550, y: 0 }, grid, M);
    const cells = keys(areaCells(a, grid));
    expect(cells.has("5,4")).toBe(true);
    expect(cells.has("5,0")).toBe(true);
    expect(cells.has("4,3")).toBe(false);
    expect(cells.size).toBe(6);
  });
  it("emanazione: intorno all'ingombro di chi la crea", () => {
    const a = placeArea({ shape: "emanation", size: 1.5, width: 0, range: 0 }, caster, { x: 0, y: 0 }, grid, M);
    expect(containsPoint(a, { x: 450, y: 450 })).toBe(true);
    expect(areaCells(a, grid).length).toBe(9);
  });
  it("cubo a distanza allineato alla griglia", () => {
    const a = placeArea({ shape: "cube", size: 3, width: 0, range: 18 }, caster, { x: 1230, y: 1260 }, grid, M);
    expect(areaCells(a, grid).length).toBe(4);
  });
});

describe("caselle delle pedine", () => {
  it("media = 1 casella, grande = 4", () => {
    expect(tokenCells(tok("a", 2, 3), grid)).toEqual([{ col: 2, row: 3 }]);
    expect(tokenCells(tok("b", 2, 3, 2), grid)).toHaveLength(4);
  });
});

describe("danni", () => {
  it("lancio a livello superiore e trucchetti", () => {
    expect(areaDamageFormula({ damage: "8d6", upcastDice: "1d6", levelsAbove: 2 })).toBe("8d6+2d6");
    expect(areaDamageFormula({ damage: "1d6", cantripFactor: cantripTier(11) })).toBe("3d6");
  });
  it("metà, niente, resistenze", () => {
    expect(areaDamageFor(27, false, "half", 1)).toBe(27);
    expect(areaDamageFor(27, true, "half", 1)).toBe(13);
    expect(areaDamageFor(27, true, "none", 1)).toBe(0);
    expect(areaDamageFor(27, false, "half", 0.5)).toBe(13);
    expect(areaDamageFor(27, true, "half", 0.5)).toBe(6);
  });
});

describe("azioni dei mostri SRD", () => {
  it("soffio a linea", () => {
    const p = parseAreaAction(
      "Dexterity Saving Throw: DC 18, each creature in a 60-foot-long, 5-foot-wide Line. Failure: 54 (12d8) Acid damage. Success: Half damage.",
    );
    expect(p).toEqual({ shape: "line", size: 18, width: 1.5, save: "dex", dc: 18, damage: "12d8", damageType: "acido", onSave: "half" });
  });
  it("cono", () => {
    const p = parseAreaAction("Constitution Saving Throw: DC 13, each creature in a 15-foot Cone. Failure: 22 (5d8) Cold damage. Success: Half damage.");
    expect(p).toMatchObject({ shape: "cone", size: 4.5, save: "con", dc: 13, damage: "5d8", damageType: "freddo" });
  });
  it("senza danni o senza area: null", () => {
    expect(parseAreaAction("Constitution Saving Throw: DC 14, each creature in a 5-foot Emanation. Failure: The target is cursed.")).toBeNull();
    expect(parseAreaAction("Melee Attack Roll: +5, reach 5 ft. Hit: 7 (1d8 + 3) Slashing damage.")).toBeNull();
  });
});
