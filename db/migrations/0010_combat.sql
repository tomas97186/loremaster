-- Fase C: combattimento a turni sulla mappa.
-- I PF restano su personaggio (scheda) o token (istanza): una sola fonte di verità.

create table combats (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  map_id uuid not null references maps (id) on delete cascade,
  encounter_id uuid references encounters (id) on delete set null,
  status text not null default 'setup' check (status in ('setup', 'active', 'ended')),
  round integer not null default 0 check (round >= 0),
  -- Turno attuale: chiave del turno (vedi combatants.turn_key); null = nessuno.
  current_turn text,
  -- Cresce a ogni modifica: evita i doppi "turno successivo".
  version integer not null default 0,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger combats_set_updated_at
  before update on combats
  for each row execute function set_updated_at();

create index combats_campaign_idx on combats (campaign_id, created_at desc);
-- Al massimo un combattimento aperto per mappa.
create unique index combats_one_open_per_map on combats (map_id) where status <> 'ended';

create table combatants (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references combats (id) on delete cascade,
  campaign_id uuid not null references campaigns (id) on delete cascade,
  token_id uuid references map_tokens (id) on delete set null,
  character_id uuid references characters (id) on delete set null,
  npc_id uuid references npcs (id) on delete set null,
  monster_id uuid references monsters (id) on delete set null,
  name text not null,
  -- Stessa chiave = stesso turno (mostri dello stesso tipo raggruppati).
  turn_key text not null,
  initiative integer,
  initiative_bonus integer not null default 0,
  -- Velocità in caselle (mostri e NPC; per i PG si legge dalla scheda).
  speed integer not null default 6 check (speed >= 0),
  -- Ordine a parità di iniziativa (più basso = prima).
  tiebreak integer not null default 0,
  hidden boolean not null default false,
  defeated boolean not null default false,
  -- Risorse del turno.
  movement_used real not null default 0 check (movement_used >= 0),
  dashed boolean not null default false,
  action_used boolean not null default false,
  bonus_used boolean not null default false,
  reaction_used boolean not null default false,
  -- Incantesimo su cui si concentra (null = nessuno).
  concentration text,
  -- Durate delle condizioni: [{ "key": "prone", "rounds": 2 }].
  condition_timers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index combatants_combat_idx on combatants (combat_id);
create index combatants_token_idx on combatants (token_id);

create table combat_log (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references combats (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  kind text not null,
  text text not null,
  -- Visibile ai giocatori (false = solo DM, es. danni ai mostri).
  public boolean not null default false,
  created_at timestamptz not null default now()
);

create index combat_log_combat_idx on combat_log (combat_id, created_at desc);
