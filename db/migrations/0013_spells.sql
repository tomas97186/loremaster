-- Fase F: libreria incantesimi della campagna e incantesimi su bersagli scelti.

-- Incantesimi homebrew della campagna (quelli SRD sono in data/srd/spells.json).
-- `data` ha la forma di una voce del compendio (lib/spells/catalog.ts).
create table campaign_spells (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  name text not null,
  level integer not null default 0 check (level between 0 and 9),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger campaign_spells_set_updated_at
  before update on campaign_spells
  for each row execute function set_updated_at();

create index campaign_spells_campaign_idx on campaign_spells (campaign_id, level, name);

-- Le "aree" diventano effetti: area piazzata, TS di bersagli scelti, colpo sicuro, cura.
alter table combat_areas
  add column kind text not null default 'area' check (kind in ('area', 'save', 'auto', 'heal')),
  add column condition text,
  alter column geometry drop not null,
  alter column save_ability drop not null,
  alter column dc drop not null;

-- Danni (o cure) tirati per il singolo bersaglio (dardi, cure); null = quelli dell'effetto.
alter table combat_area_targets
  add column hits integer not null default 1 check (hits >= 1),
  add column damage_total integer,
  add column damage_formula text;

-- Attacchi con incantesimo: più raggi dello stesso lancio, costo e slot da restituire.
alter table combat_attacks
  add column cast_id uuid,
  add column cost text not null default 'attack' check (cost in ('attack', 'action', 'bonus', 'none')),
  add column slot_kind text,
  add column slot_level integer,
  add column condition text;

create index combat_attacks_cast_idx on combat_attacks (cast_id) where cast_id is not null;
