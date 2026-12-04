// Punti ferita, PF temporanei e tiri salvezza contro la morte (regole 2024).

export interface DeathSaves {
  successes: number;
  failures: number;
}

export interface HpState {
  current: number;
  max: number;
  temp: number;
  deathSaves: DeathSaves;
}

export interface HpChange {
  state: HpState;
  /** Morte istantanea (danni residui ≥ PF massimi) o tre fallimenti. */
  dead: boolean;
  /** È appena sceso a 0 PF. */
  droppedToZero: boolean;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const noSaves = (): DeathSaves => ({ successes: 0, failures: 0 });

export function isDead(s: HpState) {
  return s.deathSaves.failures >= 3;
}

/**
 * Danni: prima si consumano i PF temporanei, poi quelli normali.
 * A 0 PF ogni danno è un fallimento al tiro contro la morte (due se critico);
 * se i danni residui raggiungono i PF massimi la morte è istantanea.
 */
export function applyDamage(s: HpState, amount: number, opts: { critical?: boolean } = {}): HpChange {
  const dmg = Math.max(0, Math.floor(amount));
  if (dmg === 0) return { state: s, dead: isDead(s), droppedToZero: false };

  const absorbed = Math.min(s.temp, dmg);
  const temp = s.temp - absorbed;
  const rest = dmg - absorbed;
  if (rest === 0) return { state: { ...s, temp }, dead: isDead(s), droppedToZero: false };

  if (s.current > 0) {
    const left = s.current - rest;
    if (left > 0) return { state: { ...s, temp, current: left }, dead: false, droppedToZero: false };
    const overflow = -left;
    const dead = overflow >= s.max;
    return {
      state: { ...s, temp, current: 0, deathSaves: dead ? { successes: 0, failures: 3 } : noSaves() },
      dead,
      droppedToZero: true,
    };
  }

  // Già a 0 PF.
  const dead = rest >= s.max;
  const failures = dead ? 3 : clamp(s.deathSaves.failures + (opts.critical ? 2 : 1), 0, 3);
  return {
    state: { ...s, temp, deathSaves: { successes: s.deathSaves.successes, failures } },
    dead: failures >= 3,
    droppedToZero: false,
  };
}

/** Cure: non superano il massimo; da 0 PF azzerano i tiri contro la morte. Non resuscitano. */
export function applyHealing(s: HpState, amount: number): HpChange {
  const heal = Math.max(0, Math.floor(amount));
  if (heal === 0 || isDead(s)) return { state: s, dead: isDead(s), droppedToZero: false };
  const current = clamp(s.current + heal, 0, s.max);
  return {
    state: { ...s, current, deathSaves: s.current === 0 ? noSaves() : s.deathSaves },
    dead: false,
    droppedToZero: false,
  };
}

/** PF temporanei: non si sommano, si tiene il valore più alto (scelta tipica). */
export function applyTempHp(s: HpState, amount: number): HpState {
  return { ...s, temp: Math.max(s.temp, Math.max(0, Math.floor(amount))) };
}

export type DeathSaveOutcome = "success" | "failure" | "stable" | "dead" | "revived";

/**
 * Tiro salvezza contro la morte: totale 10+ successo; 1 naturale = due
 * fallimenti; 20 naturale = torna a 1 PF. Tre successi: stabile; tre
 * fallimenti: morto. Senza `natural` si usa il totale come dado naturale.
 */
export function applyDeathSave(
  s: HpState,
  total: number,
  natural: number = total,
): { state: HpState; outcome: DeathSaveOutcome } {
  if (s.current > 0 || isDead(s)) return { state: s, outcome: isDead(s) ? "dead" : "success" };
  if (natural >= 20) return { state: { ...s, current: 1, deathSaves: noSaves() }, outcome: "revived" };
  if (total >= 10 && natural > 1) {
    const successes = clamp(s.deathSaves.successes + 1, 0, 3);
    return {
      state: { ...s, deathSaves: { ...s.deathSaves, successes } },
      outcome: successes >= 3 ? "stable" : "success",
    };
  }
  const failures = clamp(s.deathSaves.failures + (natural <= 1 ? 2 : 1), 0, 3);
  return {
    state: { ...s, deathSaves: { ...s.deathSaves, failures } },
    outcome: failures >= 3 ? "dead" : "failure",
  };
}

export type HpStatus = "unhurt" | "wounded" | "bloodied" | "down" | "dead";

/** Stato descrittivo (per proiettore e alleati): Illeso / Ferito / Gravemente ferito / A terra. */
export function hpStatus(s: Pick<HpState, "current" | "max"> & { deathSaves?: DeathSaves }): HpStatus {
  if (s.deathSaves && s.deathSaves.failures >= 3) return "dead";
  if (s.current <= 0) return "down";
  if (s.current >= s.max) return "unhurt";
  if (s.current <= s.max / 2) return "bloodied";
  return "wounded";
}

export const HP_STATUS_LABEL: Record<HpStatus, string> = {
  unhurt: "Illeso",
  wounded: "Ferito",
  bloodied: "Gravemente ferito",
  down: "A terra",
  dead: "Morto",
};
