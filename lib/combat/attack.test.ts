import { describe, expect, it } from "vitest";
import { attacksLeft, cellMetres, checkRange, combineMode, rangeLabel, suggestHit, tokenDistanceCells } from "./attack";
import { migrateAttackRange, readSheet } from "@/lib/rules/dnd5e/sheet";

const G = 100;
const at = (col: number, row: number, size = 1) => ({ x: (col + size / 2) * G, y: (row + size / 2) * G, size });

describe("distanza tra pedine", () => {
  it("adiacenti (anche in diagonale) = 1 casella", () => {
    expect(tokenDistanceCells(at(0, 0), at(1, 0), G)).toBe(1);
    expect(tokenDistanceCells(at(0, 0), at(1, 1), G)).toBe(1);
  });
  it("una casella vuota in mezzo = 2", () => {
    expect(tokenDistanceCells(at(0, 0), at(2, 0), G)).toBe(2);
    expect(tokenDistanceCells(at(0, 0), at(2, 2), G)).toBe(2);
  });
  it("creature grandi: si misura dal bordo", () => {
    // Grande (2x2) in (1,0)-(2,1), piccola in (0,0): adiacenti.
    expect(tokenDistanceCells(at(0, 0), at(1, 0, 2), G)).toBe(1);
    expect(tokenDistanceCells(at(0, 0), at(4, 0, 2), G)).toBe(4);
  });
  it("piedi convertiti in metri", () => {
    expect(cellMetres({ distance: 5, units: "ft" })).toBe(1.5);
    expect(cellMetres({ distance: 1.5, units: "m" })).toBe(1.5);
  });
});

describe("portata e gittata", () => {
  const melee = { kind: "melee" as const, reach: 1.5, rangeNormal: null, rangeLong: null };
  const bow = { kind: "ranged" as const, reach: null, rangeNormal: 24, rangeLong: 96 };
  it("mischia entro la portata", () => {
    expect(checkRange(melee, 1.5)).toBe("normal");
    expect(checkRange(melee, 3)).toBe("out");
    expect(checkRange({ ...melee, reach: 3 }, 3)).toBe("normal");
  });
  it("distanza: normale, lunga, fuori", () => {
    expect(checkRange(bow, 24)).toBe("normal");
    expect(checkRange(bow, 25.5)).toBe("long");
    expect(checkRange(bow, 97.5)).toBe("out");
    expect(checkRange({ ...bow, rangeLong: null }, 25.5)).toBe("out");
  });
  it("etichette", () => {
    expect(rangeLabel(melee)).toBe("Mischia 1,5 m");
    expect(rangeLabel(bow)).toBe("Distanza 24/96 m");
  });
});

describe("tiro", () => {
  it("vantaggio e svantaggio si annullano", () => {
    expect(combineMode("advantage", true)).toBe("normal");
    expect(combineMode("normal", true)).toBe("disadvantage");
    expect(combineMode("advantage", false)).toBe("advantage");
  });
  it("esito suggerito", () => {
    expect(suggestHit({ total: 5, natural: 20, ac: 18 })).toBe(true);
    expect(suggestHit({ total: 25, natural: 1, ac: 10 })).toBe(false);
    expect(suggestHit({ total: 15, natural: 10, ac: 15 })).toBe(true);
    expect(suggestHit({ total: 14, natural: 9, ac: 15 })).toBe(false);
    expect(suggestHit({ total: 14, natural: 9, ac: null })).toBe(null);
  });
  it("attacchi per Azione", () => {
    expect(attacksLeft({ perAction: 2, used: 0, actionUsed: false })).toBe(2);
    expect(attacksLeft({ perAction: 2, used: 1, actionUsed: true })).toBe(1);
    expect(attacksLeft({ perAction: 2, used: 2, actionUsed: true })).toBe(0);
    expect(attacksLeft({ perAction: 2, used: 0, actionUsed: true })).toBe(0);
  });
});

describe("gittata in testo delle schede precedenti", () => {
  it("converte le forme comuni", () => {
    expect(migrateAttackRange({ range: "24/96 m" })).toMatchObject({ kind: "ranged", rangeNormal: 24, rangeLong: 96 });
    expect(migrateAttackRange({ range: "80/320 ft" })).toMatchObject({ kind: "ranged", rangeNormal: 24, rangeLong: 96 });
    expect(migrateAttackRange({ range: "Mischia" })).toMatchObject({ kind: "melee" });
    expect(migrateAttackRange({ range: "Portata 3 m" })).toMatchObject({ kind: "melee", reach: 3 });
    expect(migrateAttackRange({ range: "" })).toMatchObject({ kind: "melee" });
  });
  it("non tocca gli attacchi già convertiti", () => {
    const a = { kind: "ranged", range: "Mischia", rangeNormal: 9 };
    expect(migrateAttackRange(a)).toBe(a);
  });
  it("la scheda letta ha i nuovi campi", () => {
    const s = readSheet({ schema_version: 1, attacks: [{ id: "a", name: "Arco", range: "24/96 m" }] });
    expect(s.attacks[0]).toMatchObject({ kind: "ranged", rangeNormal: 24, rangeLong: 96, reach: 1.5 });
    expect(s.attacksPerAction).toBe(1);
  });
});
