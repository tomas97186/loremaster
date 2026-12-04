import { describe, expect, it } from "vitest";
import {
  StatblockSchema,
  computeStatblock,
  crFromNumber,
  encounterXp,
  parseRollText,
  readStatblock,
  rechargeThreshold,
  statblockSkill,
  statblockSubtitle,
} from "./index";

/** Capitano homebrew: FOR 16 (+3), DES 14 (+2), SAG 12 (+1); GS 3. */
function captain() {
  return StatblockSchema.parse({
    size: "medium",
    type: "humanoid",
    tags: "umano",
    alignment: "legale neutrale",
    ac: 16,
    hp: { average: 52, formula: "8d8+16" },
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 13 },
    saves: { str: 5 },
    skills: { athletics: 5, perception: 3 },
    cr: "3",
    senses: { darkvision: 60 },
  });
}

describe("blocco statistiche", () => {
  it("calcola modificatori, TS, competenza, PE e percezione passiva", () => {
    const c = computeStatblock(captain());
    expect(c.modifiers).toEqual({ str: 3, dex: 2, con: 2, int: 0, wis: 1, cha: 1 });
    expect(c.saves.str).toBe(5); // dal blocco
    expect(c.saves.dex).toBe(2); // modificatore
    expect(c.proficiencyBonus).toBe(2);
    expect(c.xp).toBe(700);
    expect(c.initiative).toBe(2);
    expect(c.passivePerception).toBe(13);
    expect(c.skills.map((s) => s.key)).toEqual(["athletics", "perception"]);
    expect(c.speedCells).toBe(6);
    expect(c.tokenSize).toBe(1);
    expect(c.darkvisionCells).toBe(12);
  });

  it("valori scritti a mano e GS alti", () => {
    const sb = StatblockSchema.parse({ cr: "17", initiative: 12, passivePerception: 23, xpOverride: 20000, size: "huge" });
    const c = computeStatblock(sb);
    expect(c.proficiencyBonus).toBe(6);
    expect(c.initiative).toBe(12);
    expect(c.passivePerception).toBe(23);
    expect(c.xp).toBe(20000);
    expect(c.tokenSize).toBe(3);
  });

  it("abilità non indicate usano il modificatore", () => {
    expect(statblockSkill(captain(), "stealth")).toBe(2);
    expect(statblockSkill(captain(), "athletics")).toBe(5);
  });

  it("sottotitolo in italiano", () => {
    expect(statblockSubtitle(captain())).toBe("Umanoide Medio (umano), legale neutrale");
    expect(statblockSubtitle(StatblockSchema.parse({ type: "beast", size: "tiny", alignment: "unaligned" }))).toBe(
      "Bestia Minuscola, senza allineamento",
    );
    expect(statblockSubtitle(StatblockSchema.parse({ type: "fey", size: "small", alignment: "Chaotic Neutral" }))).toBe(
      "Folletto Piccolo, caotico neutrale",
    );
  });

  it("GS da numero", () => {
    expect(crFromNumber(0.25)).toBe("1/4");
    expect(crFromNumber(0.125)).toBe("1/8");
    expect(crFromNumber(17)).toBe("17");
  });

  it("PE di un incontro", () => {
    expect(encounterXp([{ xp: 50, quantity: 4 }, { xp: 200, quantity: 1 }])).toBe(400);
  });

  it("legge documenti incompleti senza perdere le voci valide", () => {
    const sb = readStatblock({
      ac: "quindici",
      hp: { average: 7, formula: "2d6" },
      actions: [{ id: "a", name: "Morso", desc: "x" }, { name: 3 }],
    });
    expect(sb.ac).toBe(10);
    expect(sb.hp.average).toBe(7);
    expect(sb.actions).toHaveLength(1);
    expect(sb.actions[0].name).toBe("Morso");
  });
});

describe("tiri nel testo", () => {
  it("attacco SRD: tiro per colpire e danni", () => {
    const segs = parseRollText(
      "Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Slashing damage, plus 2 (1d4) Slashing damage if the attack roll had Advantage.",
    );
    const rolls = segs.filter((s) => s.type !== "text");
    expect(rolls).toEqual([
      { type: "hit", text: "+4", bonus: 4 },
      { type: "dice", text: "5 (1d6 + 2)", formula: "1d6+2" },
      { type: "dice", text: "2 (1d4)", formula: "1d4" },
    ]);
    // Il testo ricomposto è identico all'originale.
    expect(segs.map((s) => s.text).join("")).toContain("Melee Attack Roll: +4, reach 5 ft.");
  });

  it("CD, '+N to hit', dadi nudi e meno tipografico", () => {
    const segs = parseRollText("spell save DC 20, +12 to hit with spell attacks. Morso: +5 al tiro per colpire, 1d8 − 1 danni.");
    const rolls = segs.filter((s) => s.type !== "text");
    expect(rolls).toEqual([
      { type: "dc", text: "DC 20", dc: 20 },
      { type: "hit", text: "+12", bonus: 12 },
      { type: "hit", text: "+5", bonus: 5 },
      { type: "dice", text: "1d8 − 1", formula: "1d8-1" },
    ]);
  });

  it("non scambia parole per dadi", () => {
    expect(parseRollText("The dragon deals damage.").every((s) => s.type === "text")).toBe(true);
    expect(parseRollText("hd8 o d8x").every((s) => s.type === "text")).toBe(true);
  });

  it("ricarica", () => {
    expect(rechargeThreshold("Fire Breath (Recharge 5–6)")).toBe(5);
    expect(rechargeThreshold("Teleport (Recharge 4-6)")).toBe(4);
    expect(rechargeThreshold("Sleep (1/Day)")).toBeNull();
  });
});
