// Solo lato server: usa node:crypto.
import { randomInt } from "node:crypto";
import type { Rng } from "./index";

/** Generatore crittografico, uniforme (randomInt evita il bias del modulo). */
export const cryptoRng: Rng = (sides) => randomInt(1, sides + 1);
