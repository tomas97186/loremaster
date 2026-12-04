-- Fase B: bestiario della campagna, blocchi statistiche di NPC e mostri,
-- PF per istanza sui token, mostri negli incontri.

-- Mostro / modello riutilizzabile (es. "Goblin Warrior"), importato dalla SRD 5.2 o homebrew.
create table monsters (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  name text not null,
  source text not null default 'homebrew' check (source in ('srd', 'homebrew')),
  -- Chiave della voce SRD da cui è stato importato (null = homebrew o copia modificata).
  srd_key text,
  -- Copie dal blocco statistiche, per filtri e ordinamento.
  cr numeric(6, 3) not null default 0,
  xp integer not null default 0,
  creature_type text,
  size text,
  statblock jsonb not null default '{}'::jsonb,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger monsters_set_updated_at
  before update on monsters
  for each row execute function set_updated_at();

create index monsters_campaign_id_idx on monsters (campaign_id, name);
create unique index monsters_campaign_srd_key on monsters (campaign_id, srd_key) where srd_key is not null;

-- NPC: blocco statistiche proprio (facoltativo) o un modello del bestiario.
alter table npcs
  add column statblock jsonb,
  add column monster_id uuid references monsters (id) on delete set null;

-- Token: istanza con i propri PF (mostri e NPC). I PG usano le colonne del personaggio.
alter table map_tokens
  add column monster_id uuid references monsters (id) on delete set null,
  add column hp_current integer check (hp_current >= 0),
  add column hp_max integer check (hp_max >= 0),
  add column hp_temp integer not null default 0 check (hp_temp >= 0),
  add column conditions text[] not null default '{}';

create index map_tokens_monster_id_idx on map_tokens (monster_id);

-- Mostri previsti in un incontro (il campo encounters.enemies resta come nota).
create table encounter_monsters (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  encounter_id uuid not null references encounters (id) on delete cascade,
  monster_id uuid not null references monsters (id) on delete cascade,
  quantity integer not null default 1 check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  unique (encounter_id, monster_id)
);

create index encounter_monsters_encounter_idx on encounter_monsters (encounter_id);
