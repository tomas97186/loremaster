import { describe, expect, it } from "vitest";
import {
  abilityModifier,
  applyDamage,
  applyDeathSave,
  applyHealing,
  applySheetOps,
  applyTempHp,
  casterLevel,
  computeSheet,
  hpStatus,
  legacySummary,
  longRest,
  pactSlots,
  proficiencyBonus,
  readSheet,
  shortRest,
  spellSlots,
  SheetSchema,
  type HpState,
  type Sheet,
} from "./index";

/**
 * Chierica di 5° livello, valori calcolati a mano:
 *   FOR 14 (+2), DES 10 (+0), COS 14 (+2), INT 8 (−1),
 *   SAG 15 +2 background = 17 (+3), CAR 12 +1 background = 13 (+1)
 *   competenza +3; TS competenti: SAG, CAR.
 */
function cleric5(): Sheet {
  return SheetSchema.parse({
    abilities: { str: 14, dex: 10, con: 14, int: 8, wis: 15, cha: 12 },
    backgroundBonus: { wis: 2, cha: 1 },
    species: "Nana",
    background: { name: "Accolito", originFeat: "Iniziato alla magia" },
    classes: [{ id: "c1", key: "cleric", name: "Chierico", level: 5, hitDie: 8, caster: "full", spellAbility: "wis" }],
    proficiencies: { saves: ["wis", "cha"], skills: { insight: 1, religion: 1, perception: 1, medicine: 2 } },
    attacks: [{ id: "a1", name: "Mazza", ability: "str", proficient: true, damage: "1d6", damageType: "contundente" }],
  });
}

const cols = { speed: 6, exhaustion: 0 };

describe("regole di base", () => {
  it("modificatori di caratteristica", () => {
    expect(abilityModifier(1)).toBe(-5);
    expect(abilityModifier(8)).toBe(-1);
    expect(abilityModifier(9)).toBe(-1);
    expect(abilityModifier(10)).toBe(0);
    expect(abilityModifier(15)).toBe(2);
    expect(abilityModifier(20)).toBe(5);
    expect(abilityModifier(30)).toBe(10);
  });

  it("bonus di competenza per livello", () => {
    expect([1, 4, 5, 8, 9, 12, 13, 16, 17, 20].map(proficiencyBonus)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(proficiencyBonus(0)).toBe(2);
  });
});

describe("scheda calcolata: chierica di 5° livello", () => {
  const c = computeSheet(cleric5(), cols);

  it("punteggi, livello e competenza", () => {
    expect(c.totalLevel).toBe(5);
    expect(c.proficiencyBonus).toBe(3);
    expect(c.scores).toEqual({ str: 14, dex: 10, con: 14, int: 8, wis: 17, cha: 13 });
    expect(c.modifiers).toEqual({ str: 2, dex: 0, con: 2, int: -1, wis: 3, cha: 1 });
  });

  it("tiri salvezza", () => {
    expect(c.saves.wis.modifier).toBe(6);
    expect(c.saves.cha.modifier).toBe(4);
    expect(c.saves.str.modifier).toBe(2);
    expect(c.saves.int.modifier).toBe(-1);
  });

  it("abilità, maestria e percezione passiva", () => {
    const skill = (k: string) => c.skills.find((s) => s.key === k)!.modifier;
    expect(skill("insight")).toBe(6);
    expect(skill("religion")).toBe(2);
    expect(skill("medicine")).toBe(9); // maestria: 3 + 2×3
    expect(skill("stealth")).toBe(0);
    expect(c.passivePerception).toBe(16);
  });

  it("incantesimi: CD, attacco e slot", () => {
    expect(c.spellcasting).toHaveLength(1);
    expect(c.spellcasting[0].saveDc).toBe(14);
    expect(c.spellcasting[0].attack).toBe(6);
    expect(c.slots.map((s) => s.max)).toEqual([4, 3, 2, 0, 0, 0, 0, 0, 0]);
  });

  it("attacchi, iniziativa e dadi vita", () => {
    expect(c.attacks[0]).toEqual({ id: "a1", toHit: 5, damage: "1d6+2" });
    expect(c.initiative).toBe(0);
    expect(c.hitDice).toEqual([{ classId: "c1", className: "Chierico", die: 8, total: 5, used: 0 }]);
    expect(c.speedCells).toBe(6);
  });

  it("valori sovrascritti a mano", () => {
    const s = cleric5();
    s.overrides.skills.stealth = 7;
    s.overrides.passivePerception = 20;
    s.overrides.saves.str = 9;
    const o = computeSheet(s, cols);
    expect(o.skills.find((x) => x.key === "stealth")!.modifier).toBe(7);
    expect(o.passivePerception).toBe(20);
    expect(o.saves.str.modifier).toBe(9);
  });

  it("indebolimento 2024: −2 per livello ai d20, −1 casella per livello", () => {
    const e = computeSheet(cleric5(), { speed: 6, exhaustion: 2 });
    expect(e.d20Penalty).toBe(4);
    expect(e.saves.wis.modifier).toBe(2);
    expect(e.attacks[0].toHit).toBe(1);
    expect(e.spellcasting[0].saveDc).toBe(14); // la CD non è un tiro di d20
    expect(e.passivePerception).toBe(16);
    expect(e.speedCells).toBe(4);
    expect(e.initiative).toBe(-4);
    expect(e.initiativeBase).toBe(0);
    expect(computeSheet(cleric5(), { speed: 6, exhaustion: 6 }).dead).toBe(true);
  });

  it("riepilogo per le colonne legacy", () => {
    expect(legacySummary(cleric5())).toEqual({ race: "Nana", class: "Chierico", level: 5 });
  });
});

describe("slot incantesimo 2024", () => {
  it("tabella del multiclasse", () => {
    expect(spellSlots(1)).toEqual([2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(spellSlots(9)).toEqual([4, 3, 3, 3, 1, 0, 0, 0, 0]);
    expect(spellSlots(20)).toEqual([4, 3, 3, 3, 3, 2, 2, 1, 1]);
  });

  it("livello da incantatore", () => {
    expect(casterLevel([{ level: 1, caster: "half" }])).toBe(1); // Paladino 1 nel 2024 ha 2 slot
    expect(casterLevel([{ level: 5, caster: "half" }])).toBe(3);
    expect(casterLevel([{ level: 3, caster: "half" }, { level: 2, caster: "full" }])).toBe(4);
    expect(casterLevel([{ level: 3, caster: "third" }])).toBe(1);
    expect(casterLevel([{ level: 2, caster: "third" }])).toBe(0);
    expect(casterLevel([{ level: 5, caster: "pact" }, { level: 4, caster: "none" }])).toBe(0);
  });

  it("magia del patto", () => {
    expect(pactSlots(1)).toEqual({ count: 1, level: 1 });
    expect(pactSlots(2)).toEqual({ count: 2, level: 1 });
    expect(pactSlots(5)).toEqual({ count: 2, level: 3 });
    expect(pactSlots(11)).toEqual({ count: 3, level: 5 });
    expect(pactSlots(17)).toEqual({ count: 4, level: 5 });
  });
});

describe("punti ferita", () => {
  const base: HpState = { current: 20, max: 30, temp: 5, deathSaves: { successes: 0, failures: 0 } };

  it("i danni consumano prima i PF temporanei", () => {
    expect(applyDamage(base, 3).state).toMatchObject({ current: 20, temp: 2 });
    expect(applyDamage(base, 8).state).toMatchObject({ current: 17, temp: 0 });
  });

  it("a 0 PF: a terra, morte istantanea se i danni residui ≥ PF massimi", () => {
    const down = applyDamage(base, 30);
    expect(down.state.current).toBe(0);
    expect(down.droppedToZero).toBe(true);
    expect(down.dead).toBe(false);
    expect(applyDamage(base, 25 + 30).dead).toBe(true);
  });

  it("danni a 0 PF = fallimenti contro la morte (due se critico)", () => {
    const zero: HpState = { ...base, current: 0, temp: 0 };
    expect(applyDamage(zero, 1).state.deathSaves.failures).toBe(1);
    expect(applyDamage(zero, 1, { critical: true }).state.deathSaves.failures).toBe(2);
    expect(applyDamage({ ...zero, deathSaves: { successes: 0, failures: 2 } }, 1).dead).toBe(true);
  });

  it("cure: massimo rispettato, da 0 PF si azzerano i tiri contro la morte", () => {
    expect(applyHealing(base, 50).state.current).toBe(30);
    const healed = applyHealing({ ...base, current: 0, deathSaves: { successes: 1, failures: 2 } }, 4).state;
    expect(healed.current).toBe(4);
    expect(healed.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it("PF temporanei: resta il valore più alto", () => {
    expect(applyTempHp(base, 3).temp).toBe(5);
    expect(applyTempHp(base, 8).temp).toBe(8);
  });

  it("tiri contro la morte", () => {
    const zero: HpState = { ...base, current: 0 };
    expect(applyDeathSave(zero, 10).outcome).toBe("success");
    expect(applyDeathSave(zero, 9).outcome).toBe("failure");
    expect(applyDeathSave(zero, 1).state.deathSaves.failures).toBe(2);
    expect(applyDeathSave(zero, 20).state.current).toBe(1);
    expect(applyDeathSave({ ...zero, deathSaves: { successes: 2, failures: 0 } }, 15).outcome).toBe("stable");
    // indebolimento: 12 naturale − 4 = 8 → fallimento, ma non doppio
    expect(applyDeathSave(zero, 8, 12).state.deathSaves.failures).toBe(1);
  });

  it("stato descrittivo", () => {
    expect(hpStatus({ current: 30, max: 30 })).toBe("unhurt");
    expect(hpStatus({ current: 20, max: 30 })).toBe("wounded");
    expect(hpStatus({ current: 15, max: 30 })).toBe("bloodied");
    expect(hpStatus({ current: 0, max: 30 })).toBe("down");
  });
});

describe("riposi", () => {
  const sheet = (() => {
    const s = cleric5();
    s.classes[0].hitDiceUsed = 3;
    s.spellcasting.slotsUsed = [4, 2, 1, 0, 0, 0, 0, 0, 0];
    s.spellcasting.pactUsed = 1;
    s.resources = [
      { id: "r1", name: "Incanalare divinità", max: 2, used: 2, recharge: "short" },
      { id: "r2", name: "Altro", max: 1, used: 1, recharge: "long" },
    ];
    return s;
  })();
  const hp: HpState = { current: 10, max: 38, temp: 4, deathSaves: { successes: 0, failures: 0 } };

  it("riposo breve: risorse brevi e slot del patto", () => {
    const r = shortRest({ sheet, hp, exhaustion: 1 });
    expect(r.sheet.resources.map((x) => x.used)).toEqual([0, 1]);
    expect(r.sheet.spellcasting.pactUsed).toBe(0);
    expect(r.sheet.spellcasting.slotsUsed[0]).toBe(4);
    expect(r.hp.current).toBe(10);
  });

  it("riposo lungo 2024: tutto, dadi vita compresi; PF temporanei persi; −1 indebolimento", () => {
    const r = longRest({ sheet, hp, exhaustion: 2 });
    expect(r.hp).toMatchObject({ current: 38, temp: 0 });
    expect(r.sheet.classes[0].hitDiceUsed).toBe(0);
    expect(r.sheet.spellcasting.slotsUsed.every((x) => x === 0)).toBe(true);
    expect(r.sheet.resources.every((x) => x.used === 0)).toBe(true);
    expect(r.exhaustion).toBe(1);
    expect(() => longRest({ sheet, hp: { ...hp, current: 0 }, exhaustion: 0 })).toThrow();
  });
});

describe("lettura e modifica della scheda", () => {
  it("prima apertura: parte da razza/classe/livello", () => {
    const s = readSheet({}, { race: "Elfo", class: "mago", level: 3 });
    expect(s.species).toBe("Elfo");
    expect(s.classes[0]).toMatchObject({ key: "wizard", name: "Mago", level: 3, hitDie: 6, caster: "full", spellAbility: "int" });
    expect(s.proficiencies.saves).toEqual(["int", "wis"]);
  });

  it("dati parzialmente non validi: si salva il resto", () => {
    const s = readSheet({
      schema_version: 1,
      species: "Umano",
      abilities: { str: "tanta" },
      attacks: [{ id: "a1", name: "Spada" }, { name: "senza id" }],
    });
    expect(s.species).toBe("Umano");
    expect(s.abilities.str).toBe(10);
    expect(s.attacks.map((a) => a.name)).toEqual(["Spada"]);
  });

  it("set, unset, add, remove (le voci si indicano per id)", () => {
    let n = 0;
    const id = () => `id${++n}`;
    let s = applySheetOps(cleric5(), [{ op: "set", path: ["attacks", "a1", "name"], value: "Mazza +1" }], id);
    expect(s.attacks[0].name).toBe("Mazza +1");
    s = applySheetOps(s, [{ op: "add", list: "attacks", value: { name: "Balestra", ability: "dex" } }], id);
    expect(s.attacks[1]).toMatchObject({ id: "id1", name: "Balestra", ability: "dex", damage: "1d6" });
    s = applySheetOps(s, [{ op: "set", path: ["overrides", "skills", "stealth"], value: 5 }], id);
    expect(s.overrides.skills.stealth).toBe(5);
    s = applySheetOps(s, [{ op: "unset", path: ["overrides", "skills", "stealth"] }], id);
    expect(s.overrides.skills.stealth).toBeUndefined();
    s = applySheetOps(s, [{ op: "set", path: ["spellcasting", "slotsUsed", 2], value: 1 }], id);
    expect(s.spellcasting.slotsUsed[2]).toBe(1);
    s = applySheetOps(s, [{ op: "remove", list: "attacks", id: "a1" }], id);
    expect(s.attacks.map((a) => a.name)).toEqual(["Balestra"]);
  });

  it("rifiuta valori e percorsi non validi", () => {
    const id = () => "x";
    expect(() => applySheetOps(cleric5(), [{ op: "set", path: ["abilities", "str"], value: 99 }], id)).toThrow();
    expect(() => applySheetOps(cleric5(), [{ op: "set", path: ["attacks", "nope", "name"], value: "x" }], id)).toThrow();
    expect(() => applySheetOps(cleric5(), [{ op: "set", path: ["__proto__", "x"], value: 1 }], id)).toThrow();
    // le chiavi sconosciute vengono scartate dalla validazione
    const s = applySheetOps(cleric5(), [{ op: "set", path: ["hacked"], value: true }], id);
    expect((s as Record<string, unknown>).hacked).toBeUndefined();
  });
});
