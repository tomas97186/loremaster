// Valori calcolati della scheda: tutto ciò che deriva dagli input.
// Ogni valore può essere sovrascritto a mano (sheet.overrides).

import {
  ABILITIES,
  SKILLS,
  abilityModifier,
  clampExhaustion,
  exhaustionD20Penalty,
  exhaustionSpeedPenaltyCells,
  proficiencyBonus,
  type Ability,
  type ProficiencyLevel,
  type Skill,
} from "./core";
import { casterLevel, pactSlots, spellSlots } from "./spell-slots";
import type { Attack, ClassEntry, Sheet } from "./sheet";

/** Colonne SQL della scheda che entrano nei calcoli. */
export interface CombatColumns {
  speed: number;
  exhaustion: number;
}

export interface SkillValue {
  key: Skill;
  label: string;
  ability: Ability;
  proficiency: ProficiencyLevel;
  modifier: number;
  overridden: boolean;
}

export interface SpellcastingValue {
  classId: string;
  className: string;
  ability: Ability;
  saveDc: number;
  attack: number;
}

export interface AttackValue {
  id: string;
  toHit: number;
  /** Formula completa dei danni (es. "1d8+3"). */
  damage: string;
}

export interface ComputedSheet {
  totalLevel: number;
  proficiencyBonus: number;
  scores: Record<Ability, number>;
  modifiers: Record<Ability, number>;
  saves: Record<Ability, { modifier: number; proficient: boolean; overridden: boolean }>;
  skills: SkillValue[];
  passivePerception: number;
  /** Bonus d'iniziativa senza penalità d'indebolimento (va nella colonna initiative_bonus). */
  initiativeBase: number;
  /** Bonus d'iniziativa effettivo (con l'indebolimento). */
  initiative: number;
  /** Penalità ai tiri di d20 dovuta all'indebolimento (già inclusa nei modificatori). */
  d20Penalty: number;
  /** Velocità effettiva in caselle (con l'indebolimento). */
  speedCells: number;
  dead: boolean;
  spellcasting: SpellcastingValue[];
  casterLevel: number;
  slots: { level: number; max: number; used: number }[];
  pact: { count: number; level: number; used: number };
  hitDice: { classId: string; className: string; die: number; total: number; used: number }[];
  attacks: AttackValue[];
}

export function totalLevel(classes: Pick<ClassEntry, "level">[]): number {
  return classes.reduce((s, c) => s + Math.max(0, c.level), 0);
}

function formatBonus(n: number) {
  return n === 0 ? "" : n > 0 ? `+${n}` : `-${Math.abs(n)}`;
}

export function computeSheet(sheet: Sheet, cols: CombatColumns): ComputedSheet {
  const ov = sheet.overrides;
  const level = totalLevel(sheet.classes);
  const pb = ov.proficiencyBonus ?? proficiencyBonus(level);
  const exhaustion = clampExhaustion(cols.exhaustion);
  const d20Penalty = exhaustionD20Penalty(exhaustion);

  const scores = {} as Record<Ability, number>;
  const modifiers = {} as Record<Ability, number>;
  for (const a of ABILITIES) {
    scores[a] = sheet.abilities[a] + sheet.backgroundBonus[a] + sheet.otherBonus[a];
    modifiers[a] = abilityModifier(scores[a]);
  }

  const saves = {} as ComputedSheet["saves"];
  for (const a of ABILITIES) {
    const proficient = sheet.proficiencies.saves.includes(a);
    const override = ov.saves[a];
    saves[a] = {
      proficient,
      overridden: override != null,
      modifier: (override ?? modifiers[a] + (proficient ? pb : 0)) - d20Penalty,
    };
  }

  const skillBase = (key: Skill, ability: Ability) => {
    const prof = (sheet.proficiencies.skills[key] ?? 0) as ProficiencyLevel;
    return ov.skills[key] ?? modifiers[ability] + Math.floor(prof * pb);
  };

  const skills: SkillValue[] = SKILLS.map((s) => ({
    key: s.key,
    label: s.label,
    ability: s.ability,
    proficiency: (sheet.proficiencies.skills[s.key] ?? 0) as ProficiencyLevel,
    modifier: skillBase(s.key, s.ability) - d20Penalty,
    overridden: ov.skills[s.key] != null,
  }));

  // La percezione passiva non è un tiro di d20: niente penalità d'indebolimento.
  const passivePerception = ov.passivePerception ?? 10 + skillBase("perception", "wis");

  const initiativeBase = ov.initiative ?? modifiers.dex + sheet.initiativeBonus;

  const spellcasting: SpellcastingValue[] = sheet.classes
    .filter((c) => c.spellAbility && c.caster !== "none")
    .map((c) => {
      const mod = modifiers[c.spellAbility!];
      return {
        classId: c.id,
        className: c.name || "Classe",
        ability: c.spellAbility!,
        saveDc: ov.spellSaveDc ?? 8 + pb + mod,
        attack: (ov.spellAttack ?? pb + mod) - d20Penalty,
      };
    });

  const cl = casterLevel(sheet.classes);
  const auto = spellSlots(cl);
  const slots = auto.map((max, i) => ({
    level: i + 1,
    max: sheet.spellcasting.slotsOverride?.[i] ?? max,
    used: sheet.spellcasting.slotsUsed[i] ?? 0,
  }));
  const warlockLevel = sheet.classes.filter((c) => c.caster === "pact").reduce((s, c) => s + c.level, 0);
  const pactInfo = pactSlots(warlockLevel);

  const attacks: AttackValue[] = sheet.attacks.map((a) => attackValue(a, modifiers, pb, d20Penalty));

  return {
    totalLevel: level,
    proficiencyBonus: pb,
    scores,
    modifiers,
    saves,
    skills,
    passivePerception,
    initiativeBase,
    initiative: initiativeBase - d20Penalty,
    d20Penalty,
    speedCells: Math.max(0, cols.speed - exhaustionSpeedPenaltyCells(exhaustion)),
    dead: exhaustion >= 6,
    spellcasting,
    casterLevel: cl,
    slots,
    pact: { ...pactInfo, used: sheet.spellcasting.pactUsed },
    hitDice: sheet.classes.map((c) => ({
      classId: c.id,
      className: c.name || "Classe",
      die: c.hitDie,
      total: c.level,
      used: Math.min(c.level, c.hitDiceUsed),
    })),
    attacks,
  };
}

function attackValue(a: Attack, mods: Record<Ability, number>, pb: number, d20Penalty: number): AttackValue {
  const mod = mods[a.ability];
  const toHit = mod + (a.proficient ? pb : 0) + a.toHitBonus - d20Penalty;
  const flat = (a.addAbilityToDamage ? mod : 0) + a.damageBonus;
  const dice = a.damage.trim() || "0";
  return { id: a.id, toHit, damage: `${dice}${formatBonus(flat)}` };
}

/** Riepilogo per le colonne "vecchie" (elenco personaggi, AI…). */
export function legacySummary(sheet: Sheet) {
  const level = totalLevel(sheet.classes);
  return {
    race: sheet.species.trim() || null,
    class:
      sheet.classes
        .map((c) => c.name.trim())
        .filter(Boolean)
        .join(" / ") || null,
    level: level > 0 ? level : null,
  };
}
