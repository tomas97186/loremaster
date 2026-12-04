import { describe, expect, it } from "vitest";
import {
  applyMultiplier,
  buildTurns,
  concentrationDc,
  damageMultiplier,
  movementBudget,
  movementLeft,
  moveCostCells,
  nextTurn,
  previousTurn,
  swapTiebreak,
  tickTimers,
  type TurnMember,
} from "./rules";
import { applyDamage } from "@/lib/rules/dnd5e/hp";

const m = (id: string, initiative: number | null, extra: Partial<TurnMember> = {}): TurnMember => ({
  id,
  turn_key: id,
  initiative,
  initiative_bonus: 0,
  tiebreak: 0,
  defeated: false,
  ...extra,
});

describe("ordine d'iniziativa", () => {
  it("ordina per iniziativa, poi bonus, e mette in fondo chi non ha tirato", () => {
    const turns = buildTurns([
      m("a", 12, { initiative_bonus: 1 }),
      m("b", 18),
      m("c", null),
      m("d", 12, { initiative_bonus: 4 }),
    ]);
    expect(turns.map((t) => t.key)).toEqual(["b", "d", "a", "c"]);
  });

  it("raggruppa i membri con la stessa chiave in un solo turno", () => {
    const turns = buildTurns([
      m("g1", 14, { turn_key: "goblin" }),
      m("g2", 14, { turn_key: "goblin" }),
      m("pg", 15),
    ]);
    expect(turns.map((t) => [t.key, t.members.length])).toEqual([
      ["pg", 1],
      ["goblin", 2],
    ]);
  });

  it("a parità l'ordine scelto dal DM vince sul bonus", () => {
    const base = [m("a", 10, { initiative_bonus: 5 }), m("b", 10, { initiative_bonus: 1 }), m("c", 20)];
    const turns = buildTurns(base);
    expect(turns.map((t) => t.key)).toEqual(["c", "a", "b"]);
    const swap = swapTiebreak(turns, "b", -1)!;
    expect(swap).not.toBeNull();
    const after = buildTurns(base.map((x) => ({ ...x, tiebreak: swap.get(x.turn_key) ?? x.tiebreak })));
    expect(after.map((t) => t.key)).toEqual(["c", "b", "a"]);
    // non si può scavalcare un'iniziativa diversa
    expect(swapTiebreak(turns, "a", -1)).toBeNull();
  });
});

describe("avanzamento dei turni", () => {
  const turns = buildTurns([m("a", 20), m("b", 15), m("c", 10, { defeated: true }), m("d", 5)]);

  it("parte dal primo al round 1", () => {
    expect(nextTurn(turns, { round: 0, current: null })).toMatchObject({ round: 1, current: "a" });
  });

  it("salta i turni sconfitti e cambia round dopo l'ultimo", () => {
    expect(nextTurn(turns, { round: 1, current: "b" })).toMatchObject({ round: 1, current: "d" });
    expect(nextTurn(turns, { round: 1, current: "d" })).toMatchObject({ round: 2, current: "a", wrapped: true });
  });

  it("torna indietro, anche al round precedente, ma non prima del round 1", () => {
    expect(previousTurn(turns, { round: 2, current: "a" })).toEqual({ round: 1, current: "d" });
    expect(previousTurn(turns, { round: 1, current: "d" })).toEqual({ round: 1, current: "b" });
    expect(previousTurn(turns, { round: 1, current: "a" })).toEqual({ round: 1, current: "a" });
  });

  it("un gruppo si salta solo se tutti i membri sono sconfitti", () => {
    const g = buildTurns([
      m("x", 20),
      m("g1", 10, { turn_key: "g", defeated: true }),
      m("g2", 10, { turn_key: "g" }),
    ]);
    expect(nextTurn(g, { round: 1, current: "x" }).current).toBe("g");
  });
});

describe("movimento", () => {
  it("diagonale = 1 casella, in linea retta", () => {
    expect(moveCostCells({ x: 50, y: 50 }, { x: 350, y: 250 }, 100)).toBe(3);
    expect(moveCostCells({ x: 50, y: 50 }, { x: 50, y: 50 }, 100)).toBe(0);
  });

  it("budget con Scatto e condizioni che azzerano la velocità", () => {
    expect(movementBudget({ speed: 6, dashed: false, conditions: [] })).toBe(6);
    expect(movementBudget({ speed: 6, dashed: true, conditions: [] })).toBe(12);
    expect(movementBudget({ speed: 6, dashed: false, conditions: ["grappled"] })).toBe(0);
    expect(movementLeft({ speed: 6, dashed: false, conditions: [], used: 4 })).toBe(2);
    expect(movementLeft({ speed: 6, dashed: false, conditions: [], used: 9 })).toBe(0);
  });
});

describe("danni", () => {
  const dragon = { immunities: "Fire", resistances: "Cold; Bludgeoning", vulnerabilities: "Radiant" };

  it("riconosce immunità, resistenze e vulnerabilità dal blocco", () => {
    expect(damageMultiplier(dragon, "fuoco")).toBe(0);
    expect(damageMultiplier(dragon, "freddo")).toBe(0.5);
    expect(damageMultiplier(dragon, "contundente")).toBe(0.5);
    expect(damageMultiplier(dragon, "radioso")).toBe(2);
    expect(damageMultiplier(dragon, "tagliente")).toBe(1);
    expect(damageMultiplier(dragon, null)).toBe(1);
    expect(damageMultiplier({ resistances: "danni da fuoco" }, "fuoco")).toBe(0.5);
  });

  it("la resistenza arrotonda per difetto, poi i PF temporanei assorbono", () => {
    const dmg = applyMultiplier(9, 0.5);
    expect(dmg).toBe(4);
    const r = applyDamage({ current: 10, max: 10, temp: 3, deathSaves: { successes: 0, failures: 0 } }, dmg);
    expect(r.state).toMatchObject({ current: 9, temp: 0 });
  });

  it("CD della concentrazione", () => {
    expect(concentrationDc(7)).toBe(10);
    expect(concentrationDc(31)).toBe(15);
    expect(concentrationDc(200)).toBe(30);
  });
});

describe("durata delle condizioni", () => {
  it("scala a ogni fine turno e scade a 0", () => {
    const first = tickTimers([
      { key: "prone", rounds: 1 },
      { key: "frightened", rounds: 2 },
    ]);
    expect(first.expired).toEqual(["prone"]);
    expect(first.timers).toEqual([{ key: "frightened", rounds: 1 }]);
    const second = tickTimers(first.timers);
    expect(second.expired).toEqual(["frightened"]);
    expect(second.timers).toEqual([]);
  });
});
