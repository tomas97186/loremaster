// Tipi condivisi tra server e client per il combattimento a turni.

import type { HpStatus } from "@/lib/rules/dnd5e/hp";
import type { ConditionTimer } from "./rules";
import type { Ability } from "@/lib/rules/dnd5e/core";
import type { AreaGeometry, AreaShape, ParsedAreaAction } from "./area";
import type { MonsterKit, MonsterSpellInfo } from "./monster";

export type CombatStatus = "setup" | "active" | "ended";

export interface CombatRow {
  id: string;
  campaign_id: string;
  map_id: string;
  encounter_id: string | null;
  status: CombatStatus;
  round: number;
  current_turn: string | null;
  version: number;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
}

export interface CombatantRow {
  id: string;
  combat_id: string;
  campaign_id: string;
  token_id: string | null;
  character_id: string | null;
  npc_id: string | null;
  monster_id: string | null;
  name: string;
  turn_key: string;
  initiative: number | null;
  initiative_bonus: number;
  speed: number;
  tiebreak: number;
  hidden: boolean;
  defeated: boolean;
  movement_used: number;
  dashed: boolean;
  action_used: boolean;
  bonus_used: boolean;
  reaction_used: boolean;
  /** Attacchi già fatti nell'Azione di Attacco del turno. */
  attacks_used: number;
  concentration: string | null;
  condition_timers: ConditionTimer[];
  /** Usi delle azioni del mostro in questo combattimento (Fase G). */
  action_uses: Record<string, number>;
  /** Azioni leggendarie usate dall'inizio del suo ultimo turno. */
  legendary_used: number;
  created_at: string;
}

export type CombatantKind = "pc" | "npc" | "monster" | "other";

/** Partecipante con i dati letti da token, scheda e blocco statistiche (solo DM). */
export interface DmCombatant extends CombatantRow {
  kind: CombatantKind;
  image_url: string | null;
  color: string | null;
  hp: { current: number; max: number; temp: number } | null;
  death_saves: { successes: number; failures: number } | null;
  conditions: string[];
  ac: number | null;
  /** Tiri salvezza dal blocco statistiche (mostri e NPC; null per i PG: si leggono dalla scheda). */
  saves: Record<Ability, number> | null;
  /** Azioni ad area riconosciute nel blocco statistiche (per precompilare l'area del DM). */
  area_actions: (ParsedAreaAction & { name: string })[];
  /** Azioni del blocco statistiche lette dal testo (mostri e NPC). */
  monster: MonsterKit | null;
  /** Velocità effettiva in caselle (per i PG già ridotta dall'indebolimento). */
  speed_cells: number;
  xp: number;
  defenses: { vulnerabilities: string; resistances: string; immunities: string } | null;
  /** PG controllato da un giocatore (tira l'iniziativa dal telefono). */
  has_player: boolean;
  status: HpStatus | null;
}

export interface CombatLogEntry {
  id: string;
  kind: string;
  text: string;
  public: boolean;
  user_name: string | null;
  created_at: string;
}

export interface TurnView {
  key: string;
  initiative: number | null;
  memberIds: string[];
}

export type AttackStatus = "pending" | "hit" | "miss" | "cancelled";

/** Attacco di un giocatore (riga di combat_attacks): tutti i numeri, solo per il DM. */
export interface CombatAttack {
  id: string;
  attacker_id: string;
  target_id: string;
  round: number;
  attack_name: string;
  mode: "normal" | "advantage" | "disadvantage";
  long_range: boolean;
  to_hit_total: number;
  to_hit_natural: number | null;
  to_hit_formula: string;
  target_ac: number | null;
  suggested_hit: boolean | null;
  critical: boolean;
  damage_formula: string;
  damage_total: number;
  damage_type: string;
  multiplier: number;
  manual: boolean;
  status: AttackStatus;
  damage_applied: number | null;
  /** Raggi dello stesso incantesimo (Raggio Rovente): stesso id. */
  cast_id: string | null;
  cost: "attack" | "action" | "bonus" | "none";
  slot_kind: "slot" | "pact" | null;
  slot_level: number | null;
  /** Condizione applicata se colpisce. */
  condition: string | null;
  created_at: string;
}

/** Bersaglio di un'area, con il suo tiro salvezza (solo DM). */
export interface CombatAreaTarget {
  id: string;
  combatant_id: string;
  save_bonus: number;
  save_total: number | null;
  save_natural: number | null;
  save_source: "app" | "manual" | "dm" | null;
  success: boolean | null;
  multiplier: number;
  /** Dardi su questo bersaglio (colpo sicuro). */
  hits: number;
  /** Danni o cure tirati per questo bersaglio (colpo sicuro, cura); null = quelli dell'effetto. */
  damage_total: number | null;
  damage_formula: string | null;
}

/** area = piazzata sulla mappa; save = TS di bersagli scelti; auto = colpo sicuro; heal = cura. */
export type EffectKind = "area" | "save" | "auto" | "heal";

/** Area in attesa di conferma (solo DM). */
export interface CombatArea {
  id: string;
  caster_id: string | null;
  round: number;
  name: string;
  kind: EffectKind;
  /** Solo le aree piazzate. */
  geometry: AreaGeometry | null;
  /** Solo aree e TS. */
  save_ability: Ability | null;
  dc: number | null;
  /** Condizione per chi fallisce il TS. */
  condition: string | null;
  damage_formula: string;
  damage_total: number;
  damage_type: string;
  on_save: "half" | "none";
  manual: boolean;
  slot_kind: "slot" | "pact" | null;
  slot_level: number | null;
  cost: "action" | "bonus" | "attack" | "none";
  status: "pending" | "applied" | "cancelled";
  created_at: string;
  targets: CombatAreaTarget[];
}

/** Area visibile a tutti mentre è in attesa: solo la forma, mai bersagli o numeri. */
export interface PublicArea {
  id: string;
  name: string;
  caster_name: string | null;
  geometry: AreaGeometry;
}

/** Tiro salvezza richiesto a un proprio personaggio. */
export interface MySave {
  /** id della riga del bersaglio. */
  id: string;
  combatant_id: string;
  character_name: string;
  area_name: string;
  caster_name: string | null;
  ability: Ability;
  save_bonus: number;
  save_total: number | null;
  success: boolean | null;
}

/** Area che il personaggio può creare (incantesimo o attacco della scheda). */
export interface MyAreaOption {
  source: "spell" | "attack";
  id: string;
  name: string;
  shape: AreaShape;
  size: number;
  width: number;
  range: number;
  save: Ability;
  dc: number;
  damage: string;
  damageType: string;
  onSave: "half" | "none";
  castTime: "action" | "bonus";
  /** Incantesimi: livello (0 = trucchetto); null per gli attacchi. */
  level: number | null;
  upcastDice: string;
  concentration: boolean;
  condition: string | null;
}

/** Incantesimo su bersagli scelti che il personaggio può lanciare (Fase F). */
export interface MySpellOption {
  id: string;
  name: string;
  /** 0 = trucchetto. */
  level: number;
  kind: "attack" | "save" | "auto" | "heal";
  attackKind: "melee" | "ranged";
  /** Gittata in metri (1,5 = contatto). */
  range: number;
  /** Raggi/dardi o bersagli massimi allo slot base (trucchetti già scalati). */
  count: number;
  countUpcast: number;
  /** Bonus al tiro per colpire con incantesimi. */
  toHit: number;
  save: Ability;
  dc: number;
  /** Danni o cure per raggio, dardo o bersaglio (trucchetti scalati, modificatore incluso). */
  damage: string;
  damageType: string;
  upcastDice: string;
  onSave: "half" | "none";
  condition: string | null;
  castTime: "action" | "bonus";
  concentration: boolean;
}

export interface DmCombatState {
  combat: CombatRow | null;
  combatants: DmCombatant[];
  turns: TurnView[];
  log: CombatLogEntry[];
  /** Attacchi in attesa di conferma. */
  attacks: CombatAttack[];
  /** Aree in attesa di conferma. */
  areas: CombatArea[];
  /** Incantesimi citati nei blocchi dei mostri, dal compendio (chiave: nome inglese minuscolo). */
  monsterSpells: Record<string, MonsterSpellInfo>;
}

/** Ciò che giocatori e proiettore sanno di un partecipante: mai statistiche o PF dei mostri. */
export interface PublicCombatant {
  id: string;
  name: string;
  image_url: string | null;
  color: string | null;
  token_id: string | null;
  party: boolean;
  mine: boolean;
  defeated: boolean;
  status: HpStatus | null;
  /** Solo per i PG: i PF del gruppo sono visibili a tutti. */
  hp: { current: number; max: number } | null;
  conditions: string[];
}

/** Risorse del turno di un proprio partecipante (telefono del giocatore). */
export interface MyCombatant {
  id: string;
  character_id: string;
  name: string;
  initiative: number | null;
  initiative_bonus: number;
  speed: number;
  movement_used: number;
  movement_left: number;
  dashed: boolean;
  action_used: boolean;
  bonus_used: boolean;
  reaction_used: boolean;
  concentration: string | null;
  conditions: { key: string; rounds: number | null }[];
  token_id: string | null;
  /** Attacchi della scheda, già calcolati (bonus e danni). */
  attacks: MyAttackOption[];
  attacks_per_action: number;
  attacks_used: number;
  /** Aree che può creare e slot disponibili per livello (1-9) e del patto. */
  areas: MyAreaOption[];
  /** Incantesimi su bersagli scelti. */
  spells: MySpellOption[];
  slots: { level: number; left: number }[];
  pact: { level: number; left: number } | null;
}

export interface MyAttackOption {
  id: string;
  name: string;
  toHit: number;
  damage: string;
  damageType: string;
  kind: "melee" | "ranged";
  reach: number | null;
  rangeNormal: number | null;
  rangeLong: number | null;
}

/** Ciò che il giocatore sa dei propri attacchi: l'esito, mai i danni inflitti ai nemici né la CA. */
export interface MyAttack {
  id: string;
  attacker_id: string;
  attack_name: string;
  target_name: string;
  status: AttackStatus;
  critical: boolean;
  created_at: string;
}

export interface PublicCombatState {
  combat: {
    id: string;
    status: CombatStatus;
    round: number;
    /** null anche quando agisce un partecipante ancora nascosto. */
    current_turn: string | null;
    version: number;
  } | null;
  order: { key: string; initiative: number | null; members: PublicCombatant[] }[];
  /** Token di chi è di turno (per evidenziarli sulla mappa). */
  currentTokenIds: string[];
  mine: MyCombatant[];
  /** È il turno di uno dei propri partecipanti. */
  myTurn: boolean;
  log: CombatLogEntry[];
  /** Ultimi attacchi dei propri personaggi (in attesa o risolti). */
  myAttacks: MyAttack[];
  /** Aree in attesa (si disegnano sulla mappa). */
  areas: PublicArea[];
  /** Tiri salvezza richiesti ai propri personaggi (aree ancora in attesa). */
  mySaves: MySave[];
}

export type CombatResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };
