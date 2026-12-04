// Genera data/srd/monsters.json (bestiario SRD 5.2 in bundle) dai dati Open5e.
//
// Uso:
//   1. scarica in una cartella vuota, da
//      https://github.com/open5e/open5e-api/tree/main/data/v2/wizards-of-the-coast/srd-2024,
//      i file Creature.json, CreatureAction.json, CreatureTrait.json
//   2. node scripts/build-srd-monsters.mjs <cartella>
//
// Solo il documento "srd-2024" (SRD 5.2, CC-BY-4.0): ogni voce è SRD per costruzione.
// Il testo resta in inglese, com'è nella SRD; le etichette dell'interfaccia sono in italiano.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const src = process.argv[2];
if (!src) {
  console.error("Uso: node scripts/build-srd-monsters.mjs <cartella con i JSON di Open5e srd-2024>");
  process.exit(1);
}
const load = (name) => JSON.parse(readFileSync(path.join(src, `${name}.json`), "utf8"));

const creatures = load("Creature").filter((c) => c.fields.document === "srd-2024");
const actions = load("CreatureAction");
const traits = load("CreatureTrait");

const ABILITIES = { str: "strength", dex: "dexterity", con: "constitution", int: "intelligence", wis: "wisdom", cha: "charisma" };
const SKILLS = [
  "acrobatics", "animal_handling", "arcana", "athletics", "deception", "history", "insight", "intimidation",
  "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion",
  "sleight_of_hand", "stealth", "survival",
];
const CR = [
  [0, "0"], [0.125, "1/8"], [0.25, "1/4"], [0.5, "1/2"],
  ...Array.from({ length: 30 }, (_, i) => [i + 1, String(i + 1)]),
];

const mod = (score) => Math.floor((score - 10) / 2);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "x";
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function crKey(value) {
  const n = Number(value);
  let best = CR[0];
  for (const c of CR) if (Math.abs(c[0] - n) < Math.abs(best[0] - n)) best = c;
  return best[1];
}

/** "19d12 + 133" → "19d12+133" */
const compactFormula = (f) => (f ?? "").replace(/\s+/g, "");

function byParent(list) {
  const m = new Map();
  for (const x of list) {
    const p = x.fields.parent;
    if (!m.has(p)) m.set(p, []);
    m.get(p).push(x);
  }
  return m;
}
const actionsOf = byParent(actions);
const traitsOf = byParent(traits);

function actionName(a) {
  let name = a.fields.name;
  const { uses_type: type, uses_param: param } = a.fields;
  if (type === "RECHARGE_ON_ROLL" && !/recharge/i.test(name)) name += param >= 6 ? " (Recharge 6)" : ` (Recharge ${param}–6)`;
  if (type === "RECHARGE" && !/recharge/i.test(name)) name += " (Recharge after a Short or Long Rest)";
  if (type === "PER_DAY" && !/\/day/i.test(name)) name += ` (${param}/Day)`;
  return name.replace(/\(Recharge (\d)-6\)/, "(Recharge $1–6)");
}

function entries(list, type) {
  const items = (list ?? []).filter((a) => a.fields.action_type === type);
  items.sort((a, b) => {
    const ma = /^multiattack/i.test(a.fields.name) ? 0 : 1;
    const mb = /^multiattack/i.test(b.fields.name) ? 0 : 1;
    return ma - mb || (a.fields.order_in_statblock ?? 99) - (b.fields.order_in_statblock ?? 99) || a.fields.name.localeCompare(b.fields.name);
  });
  return items.map((a) => ({ id: slug(a.fields.name), name: actionName(a), desc: a.fields.desc.trim() }));
}

function uniqueIds(list) {
  const seen = new Set();
  return list.map((e) => {
    let id = e.id;
    for (let i = 2; seen.has(id); i++) id = `${e.id}-${i}`;
    seen.add(id);
    return { ...e, id };
  });
}

/**
 * Open5e riporta "small" anche per le creature Minuscole e per gli umanoidi
 * "Medium or Small": si corregge con il dado vita (d4 = Minuscola, d8 = Media).
 */
function fixSize(size, hitDice) {
  const die = /d(\d+)/.exec(hitDice ?? "")?.[1];
  if (size === "small" && die === "4") return "tiny";
  if (size === "small" && die === "8") return "medium";
  return size;
}

const out = creatures
  .map((c) => {
    const f = c.fields;
    const abilities = Object.fromEntries(Object.entries(ABILITIES).map(([k, long]) => [k, f[`ability_score_${long}`]]));
    const saves = {};
    for (const [k, long] of Object.entries(ABILITIES)) {
      const v = f[`saving_throw_${long}`];
      if (v != null && v !== mod(abilities[k])) saves[k] = v;
    }
    const skills = {};
    for (const s of SKILLS) {
      const v = f[`skill_bonus_${s}`];
      if (v != null) skills[s] = v;
    }
    const acts = actionsOf.get(c.pk) ?? [];
    const legendary = uniqueIds(entries(acts, "LEGENDARY_ACTION"));
    const passive = f.passive_perception;
    const computedPassive = 10 + (skills.perception ?? mod(abilities.wis));

    const statblock = {
      schema_version: 1,
      size: fixSize(f.size, f.hit_dice),
      type: f.type,
      tags: "",
      alignment: f.alignment ?? "",
      ac: f.armor_class,
      // Open5e mette "natural armor" ovunque: il formato 2024 non indica l'armatura.
      acNote: "",
      hp: { average: f.hit_points, formula: compactFormula(f.hit_dice) },
      speed: {
        walk: f.walk ?? 0,
        fly: f.fly ?? 0,
        swim: f.swim ?? 0,
        climb: f.climb ?? 0,
        burrow: f.burrow ?? 0,
        hover: !!f.hover,
      },
      initiative: f.initiative_bonus != null && f.initiative_bonus !== mod(abilities.dex) ? f.initiative_bonus : null,
      abilities,
      saves,
      skills,
      vulnerabilities: cap(f.damage_vulnerabilities_display ?? ""),
      resistances: cap(f.damage_resistances_display ?? ""),
      immunities: cap(f.damage_immunities_display ?? ""),
      conditionImmunities: cap(f.condition_immunities_display ?? ""),
      senses: {
        darkvision: f.darkvision_range ?? 0,
        blindsight: f.blindsight_range ?? 0,
        tremorsense: f.tremorsense_range ?? 0,
        truesight: f.truesight_range ?? 0,
        other: "",
      },
      passivePerception: passive != null && passive !== computedPassive ? passive : null,
      languages: f.languages_desc ?? "",
      telepathy: f.telepathy_range ?? 0,
      cr: crKey(f.challenge_rating),
      xpOverride: null,
      traits: uniqueIds(
        (traitsOf.get(c.pk) ?? []).map((t) => ({ id: slug(t.fields.name), name: t.fields.name, desc: t.fields.desc.trim() })),
      ),
      actions: uniqueIds(entries(acts, "ACTION")),
      bonusActions: uniqueIds(entries(acts, "BONUS_ACTION")),
      reactions: uniqueIds(entries(acts, "REACTION")),
      legendaryActions: legendary,
      legendaryUses: legendary.length ? 3 : 0,
      legendaryNote: "",
    };
    return { key: c.pk.replace(/^srd-2024_/, ""), name: f.name, category: f.category === "Monsters" ? "monster" : "animal", statblock };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

const dest = path.join(process.cwd(), "data", "srd");
mkdirSync(dest, { recursive: true });
writeFileSync(path.join(dest, "monsters.json"), JSON.stringify(out));
console.log(`Scritti ${out.length} mostri in data/srd/monsters.json`);
