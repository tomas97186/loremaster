// Azioni dei mostri (Fase G): legge le voci di un blocco statistiche SRD 5.2
// (testo inglese) e ne ricava attacchi, tiri salvezza, aree, incantesimi, usi
// (Ricarica, X/Giorno), azioni leggendarie e la guida del Multiattacco.
// Modulo puro: niente DB né React, usato da server e client.

import { formatFormula, parseFormula } from "@/lib/dice";
import { CONDITION_KEYS, type Ability } from "@/lib/rules/dnd5e/core";
import { computeStatblock, type Statblock, type StatblockEntry } from "@/lib/rules/dnd5e/statblock";
import { rechargeThreshold } from "@/lib/rules/dnd5e/statblock-text";
import type { AreaSpec, SpellEffect } from "@/lib/rules/dnd5e/sheet";
import { ABILITY_EN, DAMAGE_EN, areaDamageFormula, cantripTier, ft, multiplyDice, parseAreaAction, type ParsedAreaAction } from "./area";

export type ActionGroup = "action" | "bonus" | "reaction" | "legendary";

export const ACTION_GROUP_LABEL: Record<ActionGroup, string> = {
  action: "Azioni",
  bonus: "Azioni bonus",
  reaction: "Reazioni",
  legendary: "Azioni leggendarie",
};

/** Ricarica (si tira un d6 a inizio turno) oppure usi limitati nel combattimento. */
export type Usage = { kind: "recharge"; min: number } | { kind: "uses"; max: number };

/** Parte di danno: formula e tipo (in italiano, "" se non riconosciuto). */
export interface DamagePart {
  formula: string;
  type: string;
}

export interface MonsterAttackSpec {
  kind: "melee" | "ranged" | "both";
  toHit: number;
  /** Portata in metri (mischia). */
  reach: number | null;
  /** Gittata in metri (distanza). */
  rangeNormal: number | null;
  rangeLong: number | null;
  damage: DamagePart[];
  /** Condizione al colpo ("it has the Grappled condition"). */
  condition: string | null;
}

export interface MonsterSaveSpec {
  save: Ability;
  dc: number;
  /** Distanza massima in metri ("within 30 feet"), se indicata. */
  range: number | null;
  damage: DamagePart[];
  onSave: "half" | "none";
  condition: string | null;
}

export interface SpellCall {
  /** Nome inglese, come nel blocco ("Scorching Ray"). */
  name: string;
  /** "(level 3 version)" → 3; null = livello base. */
  level: number | null;
}

export interface MonsterEntry {
  /** "action:rend", "legendary:pounce"… */
  key: string;
  group: ActionGroup;
  name: string;
  desc: string;
  usage: Usage | null;
  attack: MonsterAttackSpec | null;
  save: MonsterSaveSpec | null;
  area: ParsedAreaAction | null;
  /** Incantesimi lanciati da questa voce ("uses Spellcasting to cast Scorching Ray"). */
  casts: SpellCall[];
}

export interface MonsterSpell extends SpellCall {
  /** "spell:fireball" */
  key: string;
  /** null = a volontà. */
  usage: Usage | null;
}

export interface MonsterSpellcasting {
  /** Voce "Spellcasting" del blocco (il lancio usa il suo tipo di azione). */
  entryKey: string;
  group: ActionGroup;
  ability: Ability;
  dc: number;
  toHit: number;
  mod: number;
  spells: MonsterSpell[];
}

export interface MultiattackStep {
  label: string;
  /** Voci che soddisfano il passo (vuoto = da spuntare a mano). */
  keys: string[];
}

export interface MonsterKit {
  entries: MonsterEntry[];
  spellcasting: MonsterSpellcasting | null;
  multiattack: { text: string; steps: MultiattackStep[] } | null;
  legendaryUses: number;
  /** Livello per i trucchetti (= GS, almeno 1). */
  casterLevel: number;
}

// ---------------------------------------------------------------------------
// lettura del testo
// ---------------------------------------------------------------------------

const clean = (s: string) => s.replace(/[*_]/g, "").replace(/[−–]/g, "-");

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function formula(src: string): string | null {
  try {
    return formatFormula(parseFormula(src.replace(/\s+/g, "")));
  } catch {
    return null;
  }
}

/** Usi dal nome: "(Recharge 5–6)", "(2/Day)", "(Recharge after a Short or Long Rest)". */
export function readUsage(name: string): Usage | null {
  const min = rechargeThreshold(name);
  if (min) return { kind: "recharge", min };
  const day = /\((\d+)\/Day(?: Each)?\)/i.exec(name);
  if (day) return { kind: "uses", max: Number(day[1]) };
  if (/Recharge after a (?:Short or )?Long Rest/i.test(name)) return { kind: "uses", max: 1 };
  return null;
}

/**
 * Danni in un tratto di testo: "13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage".
 * Salta i danni condizionati ("plus 2 (1d4) Slashing damage if the attack roll had Advantage").
 */
export function readDamage(text: string): DamagePart[] {
  const out: DamagePart[] = [];
  for (const m of text.matchAll(/(\d+)(?:\s*\(([^)]+)\))?\s+([A-Za-z]+)\s+damage/g)) {
    const after = text.slice(m.index! + m[0].length);
    if (/^\s+if\b/i.test(after)) continue;
    const f = m[2] ? formula(m[2]) : m[1];
    const type = DAMAGE_EN[m[3].toLowerCase()];
    if (!f || type === undefined) continue;
    out.push({ formula: f, type });
  }
  return out;
}

function readCondition(text: string): string | null {
  const m = /\bhas the ([A-Za-z]+) condition/i.exec(text);
  const key = m?.[1].toLowerCase();
  return key && (CONDITION_KEYS as readonly string[]).includes(key) ? key : null;
}

/** "Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Slashing damage." */
export function readAttack(desc: string): MonsterAttackSpec | null {
  const text = clean(desc);
  const head = /^(Melee or Ranged|Melee|Ranged) Attack Roll:\s*([+-]\d+)/i.exec(text);
  if (!head) return null;
  const kindWord = head[1].toLowerCase();
  const reach = /reach (\d+) ft/i.exec(text);
  const range = /range (\d+)(?:\/(\d+))? ft/i.exec(text);
  // Il resto dopo "reach … ft." / "range … ft." è l'effetto del colpo.
  const clause = /(?:reach|range)\s[\d/]+\s*ft\.(?:\s*or\s+range\s[\d/]+\s*ft\.)?\s*/i.exec(text);
  const hit = (clause ? text.slice(clause.index + clause[0].length) : text.slice(head[0].length)).replace(/^Hit:\s*/i, "");
  const firstSentence = hit.split(/\.\s+(?=[A-Z])/)[0];
  return {
    kind: kindWord === "melee" ? "melee" : kindWord === "ranged" ? "ranged" : "both",
    toHit: Number(head[2]),
    reach: reach ? ft(reach[1]) : kindWord === "ranged" ? null : 1.5,
    rangeNormal: range ? ft(range[1]) : null,
    rangeLong: range?.[2] ? ft(range[2]) : null,
    damage: readDamage(firstSentence),
    condition: readCondition(hit),
  };
}

const SHAPE_WORDS = /-foot(?:-long|-radius|-wide)?\s+(?:Cone|Sphere|Cube|Emanation|Cylinder|Line)/i;

/** "Wisdom Saving Throw: DC 16, one creature … within 30 feet. Failure: …" (non ad area). */
export function readSave(desc: string): MonsterSaveSpec | null {
  const text = clean(desc);
  const m = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) Saving Throw:\s*DC\s*(\d+)/i.exec(text);
  if (!m || SHAPE_WORDS.test(text)) return null;
  const within = /within (\d+) (?:feet|ft)/i.exec(text);
  const fail = /Failure:\s*([\s\S]*?)(?=Success:|Failure or Success:|$)/i.exec(text)?.[1] ?? "";
  return {
    save: ABILITY_EN[m[1].toLowerCase()],
    dc: Number(m[2]),
    range: within ? ft(within[1]) : null,
    damage: readDamage(fail.split(/\.\s+(?=[A-Z])/)[0]),
    onSave: /Success:\s*Half damage/i.test(text) ? "half" : "none",
    condition: readCondition(fail),
  };
}

/** "casts Misty Step", "to cast Scorching Ray (level 3 version)", "casts Bless, Dispel Magic, or Healing Word". */
export function readCasts(desc: string): SpellCall[] {
  const text = clean(desc);
  const m = /\bcasts?\s+((?:[A-Z][\w'’]*(?:\s+(?:of|the|and|to|from)?\s*[A-Z][\w'’]*)*(?:\s*\(level \d version\))?(?:,\s*(?:or\s+)?|\s+or\s+)?)+)/.exec(
    text.replace(/\bto cast\b/g, "casts"),
  );
  if (!m) return [];
  return m[1]
    .split(/,\s*(?:or\s+)?|\s+or\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(spellCall);
}

function spellCall(raw: string): SpellCall {
  const lvl = /\(level (\d) version\)/i.exec(raw);
  return { name: raw.replace(/\(.*?\)/g, "").trim(), level: lvl ? Number(lvl[1]) : null };
}

const SPELL_LIST = /(At Will|(\d+)\/Day(?: Each)?):\s*(.+)/i;

/** Voce "Spellcasting": abilità, CD, bonus e liste per frequenza. */
export function readSpellcasting(
  entry: StatblockEntry,
  key: string,
  group: ActionGroup,
  mods: Record<Ability, number>,
  pb: number,
): MonsterSpellcasting {
  const text = clean(entry.desc);
  const abil = /using (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) as the spellcasting ability/i.exec(text);
  const ability: Ability = abil
    ? ABILITY_EN[abil[1].toLowerCase()]
    : (["int", "wis", "cha"] as Ability[]).reduce((a, b) => (mods[b] > mods[a] ? b : a));
  const mod = mods[ability];
  const dc = /spell save DC (\d+)/i.exec(text);
  const hit = /([+-]\d+) to hit with spell attacks/i.exec(text);
  const spells: MonsterSpell[] = [];
  for (const line of text.split("\n")) {
    const m = SPELL_LIST.exec(line.replace(/^\s*-\s*/, ""));
    if (!m) continue;
    const usage: Usage | null = m[2] ? { kind: "uses", max: Number(m[2]) } : null;
    for (const raw of m[3].split(/,\s*/)) {
      const call = spellCall(raw);
      if (!call.name) continue;
      spells.push({ ...call, key: `spell:${slug(call.name)}`, usage });
    }
  }
  return {
    entryKey: key,
    group,
    ability,
    mod,
    dc: dc ? Number(dc[1]) : 8 + pb + mod,
    toHit: hit ? Number(hit[1]) : pb + mod,
    spells,
  };
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const count = (w: string) => NUMBERS[w.toLowerCase()] ?? (Number(w) || 1);

/** Guida del Multiattacco: "makes two Claw attacks and one Bite attack" → [Claw, Claw, Bite]. */
export function readMultiattack(desc: string, entries: MonsterEntry[]): MultiattackStep[] {
  const text = clean(desc).split(/\.\s/)[0].replace(/\.$/, "");
  const body = /\bmakes\s+(.+)$/i.exec(text)?.[1];
  if (!body) return [];
  const main = body.split(/,?\s+or it makes\s+/i)[0];

  const keyOf = (name: string) => {
    const n = name.trim().toLowerCase();
    const singular = n.replace(/s$/, "");
    const e = entries.find((x) => {
      const base = x.name.replace(/\(.*?\)/g, "").trim().toLowerCase();
      return base === n || base === singular || base.replace(/s$/, "") === singular;
    });
    return e?.key ?? null;
  };
  const step = (names: string[]): MultiattackStep => {
    const keys = names.map(keyOf).filter((k): k is string => !!k);
    return { label: names.join(" o "), keys };
  };
  const split = (s: string) =>
    s
      .replace(/^either\s+/i, "")
      .replace(/\s+if available$/i, "")
      .split(/,\s*(?:or\s+)?|\s+or\s+|\s+and\s+/)
      .map((x) => x.trim())
      .filter(Boolean);

  const any = /^(\w+)\s+attacks?,\s*using\s+(.+?)\s+in any combination/i.exec(main);
  if (any) {
    const n = count(any[1]);
    return Array.from({ length: n }, () => step(split(any[2])));
  }

  const steps: MultiattackStep[] = [];
  for (const part of main.split(/,\s*(?:and\s+)?|\s+and\s+(?=(?:one|two|three|four|five|six|\d+|uses)\b)/i)) {
    const p = part.trim();
    const atk = /^(\w+)\s+(.+?)\s+attacks?$/i.exec(p);
    const use = /^uses\s+(.+)$/i.exec(p);
    if (atk && (NUMBERS[atk[1].toLowerCase()] || /^\d+$/.test(atk[1]))) {
      const n = count(atk[1]);
      for (let i = 0; i < n; i++) steps.push(step(split(atk[2])));
    } else if (use) {
      steps.push(step(split(use[1])));
    }
  }
  return steps;
}

const GROUPS: [ActionGroup, keyof Pick<Statblock, "actions" | "bonusActions" | "reactions" | "legendaryActions">][] = [
  ["action", "actions"],
  ["bonus", "bonusActions"],
  ["reaction", "reactions"],
  ["legendary", "legendaryActions"],
];

/** Tutte le azioni leggibili di un blocco statistiche. */
export function readMonsterKit(sb: Statblock): MonsterKit {
  const computed = computeStatblock(sb);
  const entries: MonsterEntry[] = [];
  let spellcasting: MonsterSpellcasting | null = null;
  let multiDesc: string | null = null;

  for (const [group, list] of GROUPS) {
    for (const e of sb[list]) {
      const key = `${group}:${e.id || slug(e.name)}`;
      if (/^Multiattack/i.test(e.name)) {
        multiDesc = e.desc;
        continue;
      }
      if (/^Spellcasting/i.test(e.name) && !spellcasting) {
        spellcasting = readSpellcasting(e, key, group, computed.modifiers, computed.proficiencyBonus);
        continue;
      }
      const attack = readAttack(e.desc);
      const area = attack ? null : parseAreaAction(clean(e.desc));
      entries.push({
        key,
        group,
        name: e.name,
        desc: e.desc,
        usage: readUsage(e.name),
        attack,
        area,
        save: attack || area ? null : readSave(e.desc),
        casts: attack || area ? [] : readCasts(e.desc),
      });
    }
  }

  return {
    entries,
    spellcasting,
    multiattack: multiDesc ? { text: multiDesc, steps: readMultiattack(multiDesc, entries) } : null,
    legendaryUses: sb.legendaryActions.length ? Math.max(1, sb.legendaryUses || 3) : 0,
    casterLevel: Math.max(1, Math.floor(computed.crValue)),
  };
}

// ---------------------------------------------------------------------------
// usi e azioni
// ---------------------------------------------------------------------------

/** Cosa consuma un'azione: la voce (o l'incantesimo) e il tipo di azione. */
export interface Spend {
  /** Chiave degli usi ("action:fire-breath", "spell:fireball"), null se illimitata. */
  useKey: string | null;
  usage: Usage | null;
  group: ActionGroup;
  name: string;
}

/**
 * `via` = chiave di una voce del blocco oppure di un incantesimo della lista
 * Spellcasting. null se la chiave non esiste.
 */
export function spendFor(kit: MonsterKit, via: string): Spend | null {
  const entry = kit.entries.find((e) => e.key === via);
  if (entry) return { useKey: entry.usage ? entry.key : null, usage: entry.usage, group: entry.group, name: entry.name };
  const sc = kit.spellcasting;
  const spell = sc?.spells.find((s) => s.key === via);
  if (sc && spell) return { useKey: spell.usage ? spell.key : null, usage: spell.usage, group: sc.group, name: spell.name };
  return null;
}

/** Usi rimasti (null = illimitata). Ricarica: 1 se carica, 0 se da ricaricare. */
export function usesLeft(usage: Usage | null, used: number) {
  if (!usage) return null;
  return Math.max(0, (usage.kind === "recharge" ? 1 : usage.max) - used);
}

/** Motivo per cui l'azione non si può usare ora, oppure null. */
export function spendProblem(kit: MonsterKit, spend: Spend, state: { uses: Record<string, number>; legendaryUsed: number }) {
  if (spend.useKey && usesLeft(spend.usage, state.uses[spend.useKey] ?? 0) === 0) {
    return spend.usage?.kind === "recharge" ? `${spend.name}: non è ancora ricaricato.` : `${spend.name}: usi esauriti.`;
  }
  if (spend.group === "legendary" && state.legendaryUsed >= kit.legendaryUses) {
    return "Azioni leggendarie esaurite fino al suo prossimo turno.";
  }
  return null;
}

/** Voci con Ricarica da tirare a inizio turno (già usate). */
export function pendingRecharges(kit: MonsterKit, uses: Record<string, number>) {
  return kit.entries.filter((e) => e.usage?.kind === "recharge" && (uses[e.key] ?? 0) > 0) as (MonsterEntry & {
    usage: { kind: "recharge"; min: number };
  })[];
}

export function readUses(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  return out;
}

/** "1d6+2 tagliente + 2d4 fuoco" */
export function damageLabel(parts: DamagePart[]) {
  return parts.map((p) => `${p.formula}${p.type ? ` ${p.type}` : ""}`).join(" + ");
}

/** "+4 · 1,5 m" / "+4 · 24/96 m" */
export function attackLabel(a: MonsterAttackSpec) {
  const m = (n: number) => String(n).replace(".", ",");
  const reach = a.reach != null && a.kind !== "ranged" ? `portata ${m(a.reach)} m` : "";
  const range = a.rangeNormal != null ? `gittata ${m(a.rangeNormal)}${a.rangeLong ? `/${m(a.rangeLong)}` : ""} m` : "";
  return [`${a.toHit >= 0 ? "+" : ""}${a.toHit}`, reach, range].filter(Boolean).join(" · ");
}

// ---------------------------------------------------------------------------
// incantesimi dei mostri (con le meccaniche del compendio, Fase F)
// ---------------------------------------------------------------------------

/** Ciò che serve del compendio per lanciare un incantesimo di un mostro. */
export interface MonsterSpellInfo {
  ref: string;
  /** Nome italiano. */
  name: string;
  nameEn: string;
  level: number;
  concentration: boolean;
  area: AreaSpec | null;
  effect: SpellEffect | null;
}

export type MonsterSpellPlan =
  | {
      kind: "area";
      name: string;
      level: number;
      shape: AreaSpec["shape"];
      size: number;
      width: number;
      /** Dalla pedina (0) o in un punto a scelta. */
      fromSelf: boolean;
      save: Ability;
      dc: number;
      damage: string;
      damageType: string;
      onSave: "half" | "none";
      condition: string | null;
      concentration: boolean;
    }
  | {
      kind: "attack" | "save" | "auto" | "heal";
      name: string;
      level: number;
      /** Raggi, dardi o bersagli massimi. */
      count: number;
      /** Danni o cure per raggio, dardo o bersaglio ("" = nessuno). */
      unit: string;
      damageType: string;
      toHit: number;
      attackKind: "melee" | "ranged";
      range: number;
      save: Ability;
      dc: number;
      onSave: "half" | "none";
      condition: string | null;
      concentration: boolean;
    }
  | { kind: "none"; name: string; level: number; concentration: boolean };

/** Calcola l'incantesimo lanciato da un mostro al livello indicato (o base), con CD e bonus del blocco. */
export function monsterSpellPlan(
  info: MonsterSpellInfo,
  call: SpellCall,
  sc: Pick<MonsterSpellcasting, "dc" | "toHit" | "mod">,
  casterLevel: number,
): MonsterSpellPlan {
  const level = Math.max(info.level, call.level ?? info.level);
  const above = info.level > 0 ? level - info.level : 0;
  const tier = info.level === 0 ? cantripTier(casterLevel) : 1;
  const base = { name: info.name || call.name, level, concentration: info.concentration };

  if (info.area) {
    const a = info.area;
    return {
      ...base,
      kind: "area",
      shape: a.shape,
      size: a.size,
      width: a.width,
      fromSelf: a.range === 0,
      save: a.save,
      dc: a.dc === "fixed" ? a.dcFixed : sc.dc,
      damage: safe(() => areaDamageFormula({ damage: a.damage, upcastDice: a.upcastDice, levelsAbove: above, cantripFactor: a.cantripScaling ? tier : 1 }), a.damage),
      damageType: a.damageType,
      onSave: a.onSave,
      condition: a.condition,
    };
  }
  const e = info.effect;
  if (!e) return { ...base, kind: "none" };
  let unit = e.damage.replace(/\s+/g, "");
  if (unit && e.cantripScaling && tier > 1) unit = safe(() => multiplyDice(unit, tier), unit);
  if (unit && above > 0 && e.upcastDice.trim()) unit = safe(() => areaDamageFormula({ damage: unit, upcastDice: e.upcastDice, levelsAbove: above }), unit);
  if (unit && e.addAbility && sc.mod) unit = `${unit}${sc.mod > 0 ? "+" : ""}${sc.mod}`;
  return {
    ...base,
    kind: e.kind,
    count: (e.countScaling && info.level === 0 ? e.count * tier : e.count) + e.countUpcast * above,
    unit,
    damageType: e.damageType,
    toHit: sc.toHit,
    attackKind: e.attackKind,
    range: e.range,
    save: e.save,
    dc: e.dc === "fixed" ? e.dcFixed : sc.dc,
    onSave: e.onSave,
    condition: e.condition,
  };
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Nomi inglesi (minuscoli) degli incantesimi citati nel blocco, per cercarli nel compendio. */
export function kitSpellNames(kit: MonsterKit): string[] {
  const names = new Set<string>();
  for (const s of kit.spellcasting?.spells ?? []) names.add(s.name.toLowerCase());
  for (const e of kit.entries) for (const c of e.casts) names.add(c.name.toLowerCase());
  return [...names];
}


// ---------------------------------------------------------------------------
// mossa: cosa fa una voce (o un incantesimo) quando il DM la usa
// ---------------------------------------------------------------------------

export type MonsterMove =
  | { kind: "attack"; name: string; spec: MonsterAttackSpec; strikes: number; concentration: string | null }
  | {
      kind: "save" | "auto" | "heal";
      name: string;
      save: Ability;
      dc: number;
      /** Danni o cure per bersaglio (TS, cura) o per dardo (colpo sicuro); "" = nessuno. */
      unit: string;
      damageType: string;
      onSave: "half" | "none";
      condition: string | null;
      range: number | null;
      /** Bersagli massimi (TS, cura) o dardi da distribuire (colpo sicuro). */
      count: number;
      concentration: string | null;
    }
  | {
      kind: "area";
      name: string;
      area: Omit<Extract<MonsterSpellPlan, { kind: "area" }>, "kind" | "name" | "level" | "concentration"> | (ParsedAreaAction & { fromSelf: boolean; condition: null });
      concentration: string | null;
    }
  | { kind: "none"; name: string; concentration: string | null };

const FALLBACK_CASTING = { dc: 13, toHit: 5, mod: 0 };

/**
 * Risolve `via` (voce del blocco o incantesimo della lista) e, per le voci che
 * lanciano più incantesimi, `spell` (nome inglese scelto). null se non esiste.
 */
export function resolveMove(
  kit: MonsterKit,
  via: string,
  spell: string | null,
  spells: Record<string, MonsterSpellInfo>,
): { spend: Spend; move: MonsterMove } | null {
  const spend = spendFor(kit, via);
  if (!spend) return null;
  const entry = kit.entries.find((e) => e.key === via);
  let call: SpellCall | null = null;
  if (entry) {
    if (entry.attack) return { spend, move: { kind: "attack", name: entry.name, spec: entry.attack, strikes: 1, concentration: null } };
    if (entry.area) return { spend, move: { kind: "area", name: entry.name, area: { ...entry.area, fromSelf: false, condition: null }, concentration: null } };
    if (entry.save) {
      const s = entry.save;
      return {
        spend,
        move: {
          kind: "save",
          name: entry.name,
          save: s.save,
          dc: s.dc,
          unit: s.damage.map((p) => p.formula).join("+"),
          damageType: s.damage[0]?.type ?? "",
          onSave: s.onSave,
          condition: s.condition,
          range: s.range,
          count: 1,
          concentration: null,
        },
      };
    }
    if (entry.casts.length === 0) return { spend, move: { kind: "none", name: entry.name, concentration: null } };
    call = entry.casts.find((c) => c.name.toLowerCase() === spell?.toLowerCase()) ?? entry.casts[0];
  } else {
    call = kit.spellcasting?.spells.find((s) => s.key === via) ?? null;
  }
  if (!call) return null;

  const info = spells[call.name.toLowerCase()];
  const label = info?.name || call.name;
  if (!info) return { spend, move: { kind: "none", name: label, concentration: null } };
  const plan = monsterSpellPlan(info, call, kit.spellcasting ?? FALLBACK_CASTING, kit.casterLevel);
  const conc = plan.concentration ? plan.name : null;
  const name = plan.level > info.level ? `${plan.name} (${plan.level}°)` : plan.name;
  switch (plan.kind) {
    case "none":
      return { spend, move: { kind: "none", name, concentration: conc } };
    case "area": {
      const area = {
        shape: plan.shape,
        size: plan.size,
        width: plan.width,
        fromSelf: plan.fromSelf,
        save: plan.save,
        dc: plan.dc,
        damage: plan.damage,
        damageType: plan.damageType,
        onSave: plan.onSave,
        condition: plan.condition,
      };
      return { spend, move: { kind: "area", name, area, concentration: conc } };
    }
    case "attack":
      return {
        spend,
        move: {
          kind: "attack",
          name,
          strikes: plan.count,
          concentration: conc,
          spec: {
            kind: plan.attackKind,
            toHit: plan.toHit,
            reach: plan.attackKind === "melee" ? Math.max(1.5, plan.range) : null,
            rangeNormal: plan.attackKind === "ranged" ? Math.max(1.5, plan.range) : null,
            rangeLong: null,
            damage: plan.unit ? [{ formula: plan.unit, type: plan.damageType }] : [],
            condition: plan.condition,
          },
        },
      };
    default:
      return {
        spend,
        move: {
          kind: plan.kind,
          name,
          save: plan.save,
          dc: plan.dc,
          unit: plan.unit,
          damageType: plan.damageType,
          onSave: plan.onSave,
          condition: plan.condition,
          range: plan.range,
          count: plan.count,
          concentration: conc,
        },
      };
  }
}
