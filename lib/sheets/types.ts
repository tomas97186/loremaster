// Tipi condivisi tra server e client per la scheda live.

import type { Sheet } from "@/lib/rules/dnd5e/sheet";
import type { DeathSaves } from "@/lib/rules/dnd5e/hp";
import type { CharacterRole } from "@/lib/live/access";
import type { RollResult } from "@/lib/dice";

export interface CombatCols {
  hp_current: number;
  hp_max: number;
  hp_temp: number;
  armor_class: number;
  /** In caselle. */
  speed: number;
  initiative_bonus: number;
  conditions: string[];
  exhaustion: number;
  heroic_inspiration: boolean;
  death_saves: DeathSaves;
}

export interface SheetCharacter extends CombatCols {
  id: string;
  campaign_id: string;
  name: string;
  image_url: string | null;
  player_name: string | null;
  sheet: Sheet;
  updated_at: string;
}

/** Ciò che un giocatore vede degli alleati: nome, ritratto, PF. */
export interface PartyMember {
  id: string;
  name: string;
  image_url: string | null;
  hp_current: number;
  hp_max: number;
  hp_temp: number;
  death_saves: DeathSaves;
  conditions: string[];
}

export interface RollEntry {
  id: string;
  character_id: string | null;
  character_name: string | null;
  user_name: string | null;
  formula: string;
  total: number;
  detail: RollResult;
  reason: string | null;
  visibility: "public" | "dm";
  created_at: string;
}

export interface LogEntry {
  id: string;
  user_name: string | null;
  kind: string;
  diff: Record<string, unknown>;
  created_at: string;
}

export interface SheetLiveState {
  role: CharacterRole | "table";
  character: SheetCharacter | null;
  party: PartyMember[];
  rolls: RollEntry[];
  log: LogEntry[];
  scale: { grid_distance: number; grid_units: "m" | "ft" };
  /** Solo per il DM: oggetti della campagna da collegare all'inventario. */
  items: { id: string; name: string }[];
}

export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
