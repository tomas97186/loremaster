import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CompendiumSpellSchema, sheetEntryFromCompendium, toIndexEntry } from "./catalog";
import { SpellSchema } from "@/lib/rules/dnd5e/sheet";

const raw = JSON.parse(readFileSync(path.join(process.cwd(), "data", "srd", "spells.json"), "utf8")) as { key: string }[];
const byKey = new Map(raw.map((s) => [s.key, CompendiumSpellSchema.parse(s)]));

describe("compendio SRD 5.2", () => {
  it("339 voci valide, tutte con nome italiano", () => {
    expect(byKey.size).toBe(339);
    expect(byKey.get("fireball")?.name).toBe("Palla di Fuoco");
    expect(byKey.get("magic-missile")?.nameEn).toBe("Magic Missile");
  });

  it("meccaniche corrette dei casi principali", () => {
    expect(byKey.get("magic-missile")?.effect).toMatchObject({ kind: "auto", count: 3, countUpcast: 1, damage: "1d4+1", damageType: "forza" });
    expect(byKey.get("scorching-ray")?.effect).toMatchObject({ kind: "attack", count: 3, countUpcast: 1, damage: "2d6" });
    expect(byKey.get("eldritch-blast")?.effect).toMatchObject({ kind: "attack", countScaling: true });
    expect(byKey.get("hold-person")?.effect).toMatchObject({ kind: "save", save: "wis", condition: "paralyzed", countUpcast: 1, damage: "" });
    expect(byKey.get("cure-wounds")?.effect).toMatchObject({ kind: "heal", addAbility: true, range: 1.5 });
    expect(byKey.get("fireball")?.area).toMatchObject({ shape: "sphere", size: 6, range: 45, damage: "8d6", upcastDice: "1d6" });
    expect(byKey.get("bless")?.effect).toBeNull();
  });

  it("una voce diventa un incantesimo valido della scheda", () => {
    const e = toIndexEntry("srd:healing-word", "srd", byKey.get("healing-word")!);
    const spell = SpellSchema.parse({ id: "x", ...sheetEntryFromCompendium(e) });
    expect(spell).toMatchObject({ name: "Parola Guaritrice", level: 1, ref: "srd:healing-word" });
    expect(spell.effect?.castTime).toBe("bonus");
    expect(spell.info).toContain("1 azione bonus");
  });
});
