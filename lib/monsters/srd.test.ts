import { describe, expect, it } from "vitest";
import { computeStatblock } from "@/lib/rules/dnd5e/statblock";
import { parseFormula } from "@/lib/dice";
import { srdIndex, srdMonster } from "./srd";

describe("bestiario SRD 5.2", () => {
  it("contiene tutte le voci", async () => {
    const index = await srdIndex();
    expect(index).toHaveLength(331);
    expect(new Set(index.map((m) => m.key)).size).toBe(331);
  });

  it("solo voci SRD (niente creature protette)", async () => {
    const keys = new Set((await srdIndex()).map((m) => m.key));
    for (const k of ["beholder", "mind-flayer", "displacer-beast", "githyanki-warrior"]) expect(keys.has(k)).toBe(false);
  });

  it("Goblin Warrior: CA 15, PF 10 (3d6), GS 1/4, 50 PE", async () => {
    const g = (await srdMonster("goblin-warrior"))!;
    expect(g.statblock.ac).toBe(15);
    expect(g.statblock.hp).toEqual({ average: 10, formula: "3d6" });
    expect(g.statblock.size).toBe("small");
    expect(g.statblock.cr).toBe("1/4");
    expect(computeStatblock(g.statblock).xp).toBe(50);
    expect(g.statblock.skills.stealth).toBe(6);
    expect(g.statblock.actions.map((a) => a.name)).toEqual(["Scimitar", "Shortbow"]);
  });

  it("Adult Red Dragon: azioni leggendarie, ricarica, iniziativa", async () => {
    const d = (await srdMonster("adult-red-dragon"))!;
    expect(d.statblock.size).toBe("huge");
    expect(d.statblock.actions[0].name).toBe("Multiattack");
    expect(d.statblock.actions.some((a) => a.name === "Fire Breath (Recharge 5–6)")).toBe(true);
    expect(d.statblock.legendaryActions.length).toBeGreaterThan(0);
    expect(d.statblock.legendaryUses).toBe(3);
    expect(computeStatblock(d.statblock).initiative).toBe(12);
    expect(computeStatblock(d.statblock).proficiencyBonus).toBe(6);
  });

  it("taglie corrette e formule dei PF valide", async () => {
    expect((await srdMonster("bat"))!.statblock.size).toBe("tiny");
    expect((await srdMonster("mage"))!.statblock.size).toBe("medium");
    for (const m of await srdIndex()) {
      const sb = (await srdMonster(m.key))!.statblock;
      expect(() => parseFormula(sb.hp.formula), m.key).not.toThrow();
    }
  });
});
