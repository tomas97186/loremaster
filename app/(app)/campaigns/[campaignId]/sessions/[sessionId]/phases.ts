// Fasi della pagina sessione, condivise tra server (fase iniziale) e client (stepper).

export type SessionPhase = "prep" | "live" | "recap";

export const SESSION_PHASES: SessionPhase[] = ["prep", "live", "recap"];

/** Valore del parametro ?fase= nell'URL, leggibile e in italiano. */
export const PHASE_PARAM: Record<SessionPhase, string> = {
  prep: "preparazione",
  live: "tavolo",
  recap: "resoconto",
};

export function phaseFromParam(value: string | string[] | undefined): SessionPhase | null {
  return SESSION_PHASES.find((p) => PHASE_PARAM[p] === value) ?? null;
}
