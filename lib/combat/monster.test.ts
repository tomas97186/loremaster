import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readStatblock } from "@/lib/rules/dnd5e/statblock";
import {
  monsterSpellPlan,
  pendingRecharges,
  readAttack,
  readCasts,
  readMonsterKit,
  readSave,
  readUsage,
  spendFor,
  spendProblem,
  usesLeft,
  type MonsterKit,
  type MonsterSpellInfo,
} from "./monster";

type Raw = { key: string; statblock: unknown };
let all: Raw[] | null = null;
async function kit(key: string): Promise<MonsterKit> {
  all ??= JSON.parse(await readFile(path.join(process.cwd(), "data", "srd", "monsters.json"), "utf8")) as Raw[];
  const m = all.find((x) => x.key === key);
  if (!m) throw new Error(`manca ${key}`);
  return readMonsterKit(readStatblock(m.statblock));
}

describe("lettura delle azioni dei mostri", () => {
  it("attacco con due tipi di danno e condizione", () => {
    const a = readAttack(
      "Melee Attack Roll: +5 (with Advantage if the target is Grappled by the ankheg), reach 5 ft. 10 (2d6 + 3) Slashing damage plus 3 (1d6) Acid damage. If the target is a Large or smaller creature, it has the Grappled condition (escape DC 13).",
    )!;
    expect(a.toHit).toBe(5);
    expect(a.kind).toBe("melee");
    expect(a.reach).toBe(1.5);
    expect(a.damage).toEqual([
      { formula: "2d6+3", type: "tagliente" },
      { formula: "1d6", type: "acido" },
    ]);
    expect(a.condition).toBe("grappled");
  });

  it("salta i danni condizionati e legge la gittata", () => {
    const a = readAttack("Ranged Attack Roll: +4, range 80/320 ft. 5 (1d6 + 2) Piercing damage, plus 2 (1d4) Piercing damage if the attack roll had Advantage.")!;
    expect(a.kind).toBe("ranged");
    expect(a.reach).toBeNull();
    expect(a.rangeNormal).toBe(24);
    expect(a.rangeLong).toBe(96);
    expect(a.damage).toEqual([{ formula: "1d6+2", type: "perforante" }]);
  });

  it("mischia o distanza, danno fisso", () => {
    const a = readAttack("Melee or Ranged Attack Roll: +5, reach 10 ft. or range 30/120 ft. 13 (3d6 + 3) Piercing damage.")!;
    expect(a.kind).toBe("both");
    expect(a.reach).toBe(3);
    expect(a.rangeNormal).toBe(9);
    expect(readAttack("Melee Attack Roll: +1, reach 5 ft. 1 Slashing damage.")!.damage).toEqual([{ formula: "1", type: "tagliente" }]);
  });

  it("tiro salvezza su un bersaglio", () => {
    const s = readSave(
      "Intelligence Saving Throw: DC 16, one creature within 30 feet that is Charmed or Grappled by the aboleth. Failure: 10 (3d6) Psychic damage. Success: Half damage.",
    )!;
    expect(s).toMatchObject({ save: "int", dc: 16, range: 9, onSave: "half", condition: null });
    expect(s.damage).toEqual([{ formula: "3d6", type: "psichico" }]);
    const banish = readSave(
      "Charisma Saving Throw: DC 21, one creature the dragon can see within 120 feet. Failure: 10 (3d6) Force damage, and the target has the Incapacitated condition and is transported.",
    )!;
    expect(banish.condition).toBe("incapacitated");
    expect(readSave("Dexterity Saving Throw: DC 21, each creature in a 60-foot Cone. Failure: 59 (17d6) Fire damage.")).toBeNull();
  });

  it("usi dal nome", () => {
    expect(readUsage("Fire Breath (Recharge 5–6)")).toEqual({ kind: "recharge", min: 5 });
    expect(readUsage("Dominate Mind (2/Day)")).toEqual({ kind: "uses", max: 2 });
    expect(readUsage("Change Shape (Recharge after a Short or Long Rest)")).toEqual({ kind: "uses", max: 1 });
    expect(readUsage("Rend")).toBeNull();
  });

  it("incantesimi lanciati da una voce", () => {
    expect(readCasts("The mage casts Misty Step, using the same spellcasting ability as Spellcasting.")).toEqual([{ name: "Misty Step", level: null }]);
    expect(readCasts("The dragon uses Spellcasting to cast Command (level 2 version). The dragon can't…")).toEqual([{ name: "Command", level: 2 }]);
    expect(readCasts("The priest casts Bless, Dispel Magic, Healing Word, or Lesser Restoration, using the same…").map((c) => c.name)).toEqual([
      "Bless",
      "Dispel Magic",
      "Healing Word",
      "Lesser Restoration",
    ]);
    expect(readCasts("The mage casts Counterspell or Shield in response to the spell's trigger").map((c) => c.name)).toEqual(["Counterspell", "Shield"]);
  });
});

describe("blocchi SRD", () => {
  it("Goblin Warrior", async () => {
    const k = await kit("goblin-warrior");
    const scimitar = k.entries.find((e) => e.name === "Scimitar")!;
    expect(scimitar.attack?.toHit).toBe(4);
    expect(scimitar.group).toBe("action");
    expect(k.entries.find((e) => e.name === "Nimble Escape")?.group).toBe("bonus");
    expect(k.multiattack).toBeNull();
    expect(k.legendaryUses).toBe(0);
  });

  it("Adult Red Dragon: multiattacco, soffio, incantesimi, leggendarie", async () => {
    const k = await kit("adult-red-dragon");
    expect(k.multiattack!.steps).toHaveLength(3);
    expect(k.multiattack!.steps.every((s) => s.keys[0] === "action:rend")).toBe(true);
    const breath = k.entries.find((e) => e.name.startsWith("Fire Breath"))!;
    expect(breath.area?.shape).toBe("cone");
    expect(breath.usage).toEqual({ kind: "recharge", min: 5 });
    expect(k.spellcasting).toMatchObject({ ability: "cha", dc: 20, toHit: 12 });
    expect(k.spellcasting!.spells.map((s) => [s.name, s.usage?.kind ?? "will"])).toEqual([
      ["Command", "will"],
      ["Detect Magic", "will"],
      ["Scorching Ray", "will"],
      ["Fireball", "uses"],
    ]);
    expect(k.legendaryUses).toBe(3);
    expect(k.entries.find((e) => e.name === "Fiery Rays")!.casts).toEqual([{ name: "Scorching Ray", level: null }]);
    expect(k.entries.find((e) => e.name === "Rend")!.attack!.damage).toHaveLength(2);
  });

  it("Mage: CD e bonus calcolati se mancano", async () => {
    const k = await kit("mage");
    expect(k.spellcasting).toMatchObject({ ability: "int", dc: 14 });
    expect(k.spellcasting!.toHit).toBe(6);
    expect(k.spellcasting!.spells.find((s) => s.name === "Fireball")?.usage).toEqual({ kind: "uses", max: 2 });
    expect(k.multiattack!.steps).toHaveLength(3);
  });

  it("Multiattacco a scelta e misto", async () => {
    const priest = await kit("priest");
    expect(priest.multiattack!.steps).toHaveLength(2);
    expect(priest.multiattack!.steps[0].keys.sort()).toEqual(["action:mace", "action:radiant-flame"]);
    const bear = await kit("brown-bear");
    expect(bear.multiattack!.steps.map((s) => s.label)).toEqual(["Bite", "Claw"]);
  });

  it("molti attacchi riconosciuti", async () => {
    all ??= JSON.parse(await readFile(path.join(process.cwd(), "data", "srd", "monsters.json"), "utf8")) as Raw[];
    let attacks = 0;
    let withDamage = 0;
    let steps = 0;
    let multi = 0;
    for (const m of all) {
      const k = readMonsterKit(readStatblock(m.statblock));
      for (const e of k.entries) {
        if (!e.attack) continue;
        attacks++;
        if (e.attack.damage.length) withDamage++;
      }
      if (k.multiattack) {
        multi++;
        if (k.multiattack.steps.length) steps++;
      }
    }
    expect(attacks).toBeGreaterThanOrEqual(420);
    expect(withDamage / attacks).toBeGreaterThan(0.95);
    expect(steps / multi).toBeGreaterThan(0.9);
  });
});

describe("usi", () => {
  it("ricarica, usi al giorno e leggendarie", async () => {
    const k = await kit("adult-red-dragon");
    const breath = spendFor(k, "action:fire-breath")!;
    expect(breath.useKey).toBe("action:fire-breath");
    expect(spendProblem(k, breath, { uses: {}, legendaryUsed: 0 })).toBeNull();
    expect(spendProblem(k, breath, { uses: { "action:fire-breath": 1 }, legendaryUsed: 0 })).toMatch(/ricaricato/);
    expect(pendingRecharges(k, { "action:fire-breath": 1 }).map((e) => e.key)).toEqual(["action:fire-breath"]);
    const fireball = spendFor(k, "spell:fireball")!;
    expect(fireball.group).toBe("action");
    expect(usesLeft(fireball.usage, 0)).toBe(1);
    expect(spendProblem(k, fireball, { uses: { "spell:fireball": 1 }, legendaryUsed: 0 })).toMatch(/esauriti/);
    const pounce = spendFor(k, "legendary:pounce")!;
    expect(spendProblem(k, pounce, { uses: {}, legendaryUsed: 3 })).toMatch(/leggendarie/);
    expect(spendFor(k, "spell:command")!.useKey).toBeNull();
  });
});

describe("incantesimi dei mostri", () => {
  const sc = { dc: 20, toHit: 12, mod: 5 };
  const ray: MonsterSpellInfo = {
    ref: "srd:scorching-ray",
    name: "Raggio Rovente",
    nameEn: "Scorching Ray",
    level: 2,
    concentration: false,
    area: null,
    effect: {
      kind: "attack", attackKind: "ranged", range: 36, count: 3, countUpcast: 1, countScaling: false, damage: "2d6", damageType: "fuoco",
      addAbility: false, upcastDice: "", cantripScaling: false, save: "dex", dc: "spell", dcFixed: 13, onSave: "none", condition: null, castTime: "action",
    },
  };

  it("raggi in più a livello superiore", () => {
    const p = monsterSpellPlan(ray, { name: "Scorching Ray", level: 3 }, sc, 17);
    expect(p).toMatchObject({ kind: "attack", count: 4, unit: "2d6", toHit: 12, level: 3 });
  });

  it("area con CD del blocco e dadi in più", () => {
    const fireball: MonsterSpellInfo = {
      ref: "srd:fireball", name: "Palla di Fuoco", nameEn: "Fireball", level: 3, concentration: false, effect: null,
      area: { shape: "sphere", size: 6, width: 1.5, range: 45, save: "dex", dc: "spell", dcFixed: 13, damage: "8d6", damageType: "fuoco", onSave: "half", castTime: "action", upcastDice: "1d6", cantripScaling: false, condition: null },
    };
    expect(monsterSpellPlan(fireball, { name: "Fireball", level: 5 }, sc, 17)).toMatchObject({ kind: "area", dc: 20, damage: "8d6+2d6", fromSelf: false });
  });
});
