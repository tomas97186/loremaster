// Genera data/srd/spells.json (compendio incantesimi SRD 5.2 in bundle) dai dati Open5e.
//
// Uso:
//   1. scarica in una cartella vuota, da
//      https://github.com/open5e/open5e-api/tree/main/data/v2/wizards-of-the-coast/srd-2024,
//      il file Spell.json
//   2. node scripts/build-srd-spells.mjs <cartella> [--review]
//
// Solo il documento "srd-2024" (SRD 5.2, CC-BY-4.0). Nomi, gittate, durate e
// componenti in italiano; descrizioni in inglese come nella SRD.
// Le meccaniche di combattimento (area, attacco, TS a bersagli, dardi, cure)
// si ricavano dai campi di Open5e e poi si correggono con MECHANICS in
// scripts/srd-spells-it.mjs: i campi di Open5e da soli non sono affidabili.
// --review stampa le meccaniche risultanti, per controllarle.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { IT_NAMES, MECHANICS } from "./srd-spells-it.mjs";

const src = process.argv[2];
if (!src) {
  console.error("Uso: node scripts/build-srd-spells.mjs <cartella con Spell.json di Open5e srd-2024> [--review]");
  process.exit(1);
}
const review = process.argv.includes("--review");

const spells = JSON.parse(readFileSync(path.join(src, "Spell.json"), "utf8")).filter((s) => s.fields.document === "srd-2024");

const DAMAGE_IT = {
  acid: "acido",
  bludgeoning: "contundente",
  cold: "freddo",
  fire: "fuoco",
  force: "forza",
  lightning: "fulmine",
  necrotic: "necrotico",
  piercing: "perforante",
  poison: "veleno",
  psychic: "psichico",
  radiant: "radioso",
  slashing: "tagliente",
  thunder: "tuono",
};
const ABILITY = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };
const SCHOOL_IT = {
  abjuration: "abiurazione",
  conjuration: "evocazione",
  divination: "divinazione",
  enchantment: "ammaliamento",
  evocation: "invocazione",
  illusion: "illusione",
  necromancy: "necromanzia",
  transmutation: "trasmutazione",
};
const CAST_IT = {
  action: "1 azione",
  "bonus-action": "1 azione bonus",
  reaction: "1 reazione",
  "1minute": "1 minuto",
  "10minutes": "10 minuti",
  "1hour": "1 ora",
};

const m = (feet) => Math.round(feet * 0.3 * 10) / 10;
const fmtM = (metres) => `${String(metres).replace(".", ",")} m`;
const compact = (f) => (f ?? "").replace(/\s+/g, "");

function rangeIt(f) {
  const t = (f.range_text ?? "").trim();
  const low = t.toLowerCase();
  if (low === "self") return { text: "Personale", metres: 0 };
  if (low === "touch") return { text: "Contatto", metres: 1.5 };
  if (low === "sight") return { text: "Vista", metres: null };
  if (low === "unlimited") return { text: "Illimitata", metres: null };
  if (low === "special") return { text: "Speciale", metres: null };
  const mi = low.match(/^(\d+)\s*miles?$/);
  if (mi) return { text: `${Number(mi[1]) * 1.5} km`, metres: null };
  const ft = low.match(/^(\d+)\s*feet$/);
  if (ft) return { text: fmtM(m(Number(ft[1]))), metres: m(Number(ft[1])) };
  const self = low.match(/^self\s*\((\d+)-foot/);
  if (self) return { text: `Personale (${fmtM(m(Number(self[1])))})`, metres: 0 };
  return { text: t, metres: f.range_unit === "feet" && f.range ? m(f.range) : null };
}

function durationIt(f) {
  const d = (f.duration ?? "").toLowerCase();
  const map = {
    instantaneous: "Istantanea",
    "1 round": "1 round",
    "6 rounds": "6 round",
    "1 minute": "1 minuto",
    "10 minutes": "10 minuti",
    "1 hour": "1 ora",
    "2 hours": "2 ore",
    "8 hours": "8 ore",
    "24 hours": "24 ore",
    "1 day": "1 giorno",
    "7 days": "7 giorni",
    "10 days": "10 giorni",
    "30 days": "30 giorni",
    "until dispelled": "Finché non viene dissolto",
    "until dispelled or triggered": "Finché non viene dissolto o attivato",
    special: "Speciale",
  };
  const base = map[d] ?? f.duration;
  return f.concentration ? `Concentrazione, fino a ${base}` : base;
}

function componentsIt(f) {
  const parts = [];
  if (f.verbal) parts.push("V");
  if (f.somatic) parts.push("S");
  if (f.material) parts.push(f.material_specified ? `M (${f.material_specified})` : "M");
  return parts.join(", ");
}

function castTime(f) {
  return f.casting_time === "bonus-action" ? "bonus" : f.casting_time === "reaction" ? "reaction" : f.casting_time === "action" ? "action" : "long";
}

const upcastDice = (f) => f.higher_level?.match(/(?:damage|healing)[^.]*?increases by (\d+d\d+)[^.]*?for each (?:spell )?slot level above/i)?.[1] ?? "";
const isCantripScaling = (f) => f.level === 0 && /\b(?:5|11|17)\b/.test(f.higher_level ?? "") && /damage/i.test(f.higher_level ?? "");
const firstDamageType = (f) => DAMAGE_IT[(f.damage_types ?? [])[0]] ?? "";
const onSaveOf = (f) => (/half as much damage/i.test(f.desc) ? "half" : "none");
const saveOf = (f) => ABILITY[(f.saving_throw_ability ?? "").toLowerCase()] ?? null;

/** Meccaniche ricavate dai campi di Open5e (si correggono poi con MECHANICS). */
function derive(f) {
  const ct = castTime(f) === "bonus" ? "bonus" : "action";
  const range = rangeIt(f).metres ?? 0;
  const save = saveOf(f);
  const damage = compact(f.damage_roll);
  const shape = { sphere: "sphere", cube: "cube", cone: "cone", line: "line", cylinder: "cylinder" }[f.shape_type ?? ""];
  if (shape && save) {
    return {
      area: {
        shape,
        size: f.shape_size ? m(f.shape_size) : 6,
        width: 1.5,
        range: shape === "cone" || shape === "line" ? 0 : range,
        save,
        damage,
        type: firstDamageType(f),
        onSave: onSaveOf(f),
        upcast: upcastDice(f),
        cantrip: isCantripScaling(f),
        castTime: ct,
      },
    };
  }
  const attack = f.desc.match(/make a (melee|ranged) spell attack/i);
  if (attack && damage) {
    return {
      effect: {
        kind: "attack",
        attackKind: attack[1].toLowerCase(),
        range,
        damage,
        type: firstDamageType(f),
        upcast: upcastDice(f),
        cantrip: isCantripScaling(f),
        castTime: ct,
      },
    };
  }
  if (save && damage && f.target_type === "creature") {
    return {
      effect: {
        kind: "save",
        range,
        damage,
        type: firstDamageType(f),
        save,
        onSave: onSaveOf(f),
        upcast: upcastDice(f),
        cantrip: isCantripScaling(f),
        castTime: ct,
      },
    };
  }
  return {};
}

// Valori di default identici agli schemi della scheda (lib/rules/dnd5e/sheet.ts).
function toArea(a) {
  return {
    shape: a.shape,
    size: a.size,
    width: a.width ?? 1.5,
    range: a.range ?? 0,
    save: a.save,
    dc: "spell",
    dcFixed: 13,
    damage: a.damage ?? "",
    damageType: DAMAGE_IT[a.type] ?? a.type ?? "",
    onSave: a.onSave ?? "half",
    castTime: a.castTime ?? "action",
    upcastDice: a.upcast ?? "",
    cantripScaling: !!a.cantrip,
    condition: a.condition ?? null,
  };
}

function toEffect(e) {
  return {
    kind: e.kind,
    attackKind: e.attackKind ?? "ranged",
    range: e.range ?? 0,
    count: e.count ?? 1,
    countUpcast: e.countUpcast ?? 0,
    countScaling: !!e.countScaling,
    damage: e.damage ?? "",
    damageType: DAMAGE_IT[e.type] ?? e.type ?? "",
    addAbility: !!e.addAbility,
    upcastDice: e.upcast ?? "",
    cantripScaling: !!e.cantrip,
    save: e.save ?? "dex",
    dc: "spell",
    dcFixed: 13,
    onSave: e.onSave ?? "none",
    condition: e.condition ?? null,
    castTime: e.castTime ?? "action",
  };
}

const missing = [];
const out = spells
  .map((s) => {
    const f = s.fields;
    const key = s.pk.replace(/^srd-2024_/, "");
    const name = IT_NAMES[key];
    if (!name) missing.push(key);
    let mech = derive(f);
    if (key in MECHANICS) {
      const o = MECHANICS[key];
      const ct = castTime(f) === "bonus" ? "bonus" : "action";
      mech = o === false ? {} : {
        ...(o.area ? { area: { castTime: ct, ...o.area } } : {}),
        ...(o.effect ? { effect: { castTime: ct, ...o.effect } } : {}),
      };
    }
    const range = rangeIt(f);
    return {
      key,
      name: name ?? f.name,
      nameEn: f.name,
      level: f.level,
      school: SCHOOL_IT[f.school] ?? f.school,
      classes: (f.classes ?? []).map((c) => c.replace(/^srd-2024_/, "")).sort(),
      castTime: castTime(f),
      castingText: CAST_IT[f.casting_time] ?? f.casting_time,
      reaction: f.reaction_condition ?? "",
      range: range.text,
      components: componentsIt(f),
      duration: durationIt(f),
      concentration: !!f.concentration,
      ritual: !!f.ritual,
      desc: f.desc.trim(),
      higher: (f.higher_level ?? "").trim(),
      area: mech.area ? toArea(mech.area) : null,
      effect: mech.effect ? toEffect(mech.effect) : null,
    };
  })
  .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "it"));

if (missing.length) console.warn("Senza nome italiano:", missing.join(", "));

if (review) {
  for (const s of out) {
    if (!s.area && !s.effect) continue;
    const a = s.area;
    const e = s.effect;
    const txt = a
      ? `AREA ${a.shape} ${a.size}m r${a.range} TS ${a.save} ${a.damage} ${a.damageType} ${a.onSave}${a.upcastDice ? ` +${a.upcastDice}/liv` : ""}${a.cantripScaling ? " trucchetto" : ""}${a.condition ? ` → ${a.condition}` : ""}`
      : `${e.kind.toUpperCase()}${e.kind === "attack" ? `(${e.attackKind})` : ""} r${e.range} x${e.count}${e.countUpcast ? `+${e.countUpcast}/liv` : ""}${e.countScaling ? " raggi×livello" : ""} ${e.damage}${e.addAbility ? "+mod" : ""} ${e.damageType}${e.kind === "save" ? ` TS ${e.save} ${e.onSave}` : ""}${e.upcastDice ? ` +${e.upcastDice}/liv` : ""}${e.cantripScaling ? " trucchetto" : ""}${e.condition ? ` → ${e.condition}` : ""}`;
    console.log(`${String(s.level)} ${s.key.padEnd(26)} ${s.castTime.padEnd(6)} ${txt}`);
  }
  process.exit(0);
}

const dest = path.join(process.cwd(), "data", "srd");
mkdirSync(dest, { recursive: true });
writeFileSync(path.join(dest, "spells.json"), JSON.stringify(out));
const n = (p) => out.filter(p).length;
console.log(
  `Scritti ${out.length} incantesimi (${n((s) => s.area)} ad area, ${n((s) => s.effect?.kind === "attack")} con attacco, ` +
    `${n((s) => s.effect?.kind === "save")} con TS a bersagli, ${n((s) => s.effect?.kind === "auto")} a colpo sicuro, ${n((s) => s.effect?.kind === "heal")} di cura).`,
);
