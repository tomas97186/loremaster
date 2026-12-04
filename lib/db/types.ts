// Tipi di dominio scritti a mano, allineati a supabase/migrations/0001_init.sql.
// Quando il progetto è collegato a un'istanza Supabase reale, si possono
// sostituire/integrare con `supabase gen types typescript --linked`.

export type QuestStatus = "idea" | "active" | "completed" | "failed";
export type SessionStatus = "planned" | "completed" | "skipped";
export type AiProvider = "gemini" | "claude";
export type SessionLinkEntityType =
  | "npc"
  | "location"
  | "quest"
  | "character"
  | "faction"
  | "item";
export type QuestLinkEntityType = "npc" | "character" | "faction" | "item";

interface Timestamped {
  created_at: string;
  updated_at: string;
}

export interface Campaign extends Timestamped {
  id: string;
  owner_id: string;
  name: string;
  description: string | null;
  setting: string | null;
  system: string | null;
  cover_image_url: string | null;
  theme_color: string | null;
  art_style: string | null;
  level_or_period: string | null;
  dm_notes: string | null;
  active_map_id: string | null;
  /** Quanto vale una casella delle mappe (predefinito 1,5 m). */
  grid_distance: number;
  grid_units: "m" | "ft";
}

export interface Location extends Timestamped {
  id: string;
  campaign_id: string;
  parent_id: string | null;
  name: string;
  type: string | null;
  description: string | null;
  image_url: string | null;
  map_url: string | null;
  public_notes: string | null;
  dm_notes: string | null;
}

export interface Faction extends Timestamped {
  id: string;
  campaign_id: string;
  name: string;
  description: string | null;
  goals: string | null;
  image_url: string | null;
  public_notes: string | null;
  dm_notes: string | null;
}

export interface Npc extends Timestamped {
  id: string;
  campaign_id: string;
  location_id: string | null;
  faction_id: string | null;
  name: string;
  role: string | null;
  description: string | null;
  image_url: string | null;
  public_notes: string | null;
  dm_notes: string | null;
  /** Blocco statistiche proprio (vedi lib/rules/dnd5e/statblock.ts); null = usa il modello. */
  statblock: unknown | null;
  /** Modello del bestiario su cui si basa. */
  monster_id: string | null;
}

export interface Character extends Timestamped {
  id: string;
  campaign_id: string;
  name: string;
  player_name: string | null;
  race: string | null;
  class: string | null;
  level: number | null;
  description: string | null;
  image_url: string | null;
  dm_notes: string | null;
  invite_code: string | null;
  /** Scheda D&D 2024 (solo input): vedi lib/rules/dnd5e/sheet.ts. */
  sheet: unknown;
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
  death_saves: { successes: number; failures: number };
}

export interface Quest extends Timestamped {
  id: string;
  campaign_id: string;
  location_id: string | null;
  faction_id: string | null;
  title: string;
  description: string | null;
  status: QuestStatus;
  public_notes: string | null;
  dm_notes: string | null;
}

export interface Item extends Timestamped {
  id: string;
  campaign_id: string;
  owner_npc_id: string | null;
  location_id: string | null;
  name: string;
  item_type: string | null;
  rarity: string | null;
  description: string | null;
  image_url: string | null;
  dm_notes: string | null;
}

export interface LoreNote extends Timestamped {
  id: string;
  campaign_id: string;
  title: string;
  content: string | null;
  is_public: boolean;
}

export interface Session extends Timestamped {
  id: string;
  campaign_id: string;
  title: string;
  session_number: number | null;
  scheduled_at: string | null;
  status: SessionStatus;
  prep_notes: string | null;
  summary: string | null;
  xp_awarded: number | null;
}

export interface Encounter extends Timestamped {
  id: string;
  session_id: string | null;
  quest_id: string | null;
  campaign_id: string;
  name: string | null;
  enemies: string | null;
  rewards: string | null;
  xp: number | null;
  completed: boolean;
  position: number;
}

export interface SessionNote {
  id: string;
  session_id: string;
  content: string;
  created_at: string;
}

export interface SessionAiMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export interface SessionKeyPoint {
  id: string;
  session_id: string;
  content: string;
  done: boolean;
  position: number;
  created_at: string;
}

export interface NpcNote {
  id: string;
  npc_id: string;
  campaign_id: string;
  content: string;
  created_at: string;
}

export interface SessionLink {
  id: string;
  session_id: string;
  campaign_id: string;
  entity_type: SessionLinkEntityType;
  entity_id: string;
  created_at: string;
}

export interface QuestLink {
  id: string;
  quest_id: string;
  campaign_id: string;
  entity_type: QuestLinkEntityType;
  entity_id: string;
  created_at: string;
}

export interface UserSettings extends Timestamped {
  user_id: string;
  ai_provider: AiProvider;
  claude_model: string | null;
}

export type WallKind = "wall" | "door" | "secret" | "window" | "invisible";
export type DoorState = "closed" | "open" | "locked";

/** Segmento della mappa, in pixel della scena. */
export interface MapWall {
  id: string;
  a: { x: number; y: number };
  b: { x: number; y: number };
  kind: WallKind;
  /** Solo per porte/porte segrete. */
  doorState?: DoorState;
}

export interface GameMap extends Timestamped {
  id: string;
  campaign_id: string;
  location_id: string | null;
  name: string;
  image_url: string | null;
  width: number;
  height: number;
  grid_size: number;
  grid_offset_x: number;
  grid_offset_y: number;
  /** null = usa la scala della campagna. */
  grid_distance: number | null;
  grid_units: "m" | "ft" | null;
  grid_color: string;
  grid_alpha: number;
  grid_visible: boolean;
  global_light: boolean;
  walls: MapWall[];
  movement_locked: boolean;
  fog: FogMask | null;
}

/** Zone già esplorate: griglia di bit (1 = vista almeno una volta), in base64. */
export interface FogMask {
  cell: number;
  cols: number;
  rows: number;
  data: string;
}

export interface CampaignPlayer {
  id: string;
  campaign_id: string;
  user_id: string;
  character_id: string;
  created_at: string;
}

export interface MapToken extends Timestamped {
  id: string;
  map_id: string;
  campaign_id: string;
  character_id: string | null;
  npc_id: string | null;
  name: string;
  image_url: string | null;
  color: string | null;
  x: number;
  y: number;
  size: number;
  vision_enabled: boolean;
  /** In caselle (null = illimitato). */
  vision_range: number | null;
  /** In caselle. */
  darkvision_range: number;
  hidden: boolean;
  monster_id: string | null;
  /** PF dell'istanza (mostri e NPC); null = nessuna statistica (o PG: PF sulla scheda). */
  hp_current: number | null;
  hp_max: number | null;
  hp_temp: number;
  conditions: string[];
}

export interface Monster extends Timestamped {
  id: string;
  campaign_id: string;
  name: string;
  source: "srd" | "homebrew";
  srd_key: string | null;
  /** numeric: arriva come stringa da Postgres. */
  cr: string | number;
  xp: number;
  creature_type: string | null;
  size: string | null;
  statblock: unknown;
  image_url: string | null;
}

export interface EncounterMonster {
  id: string;
  campaign_id: string;
  encounter_id: string;
  monster_id: string;
  quantity: number;
  created_at: string;
}
