-- Mappe tattiche: immagine + griglia + muri/porte/finestre (jsonb) e token.

create table maps (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  location_id uuid references locations (id) on delete set null,
  name text not null,
  image_url text,
  -- dimensioni della scena in pixel (coordinate di muri e token)
  width integer not null default 3000,
  height integer not null default 2000,
  grid_size real not null default 100 check (grid_size between 10 and 1000),
  grid_offset_x real not null default 0,
  grid_offset_y real not null default 0,
  grid_distance real not null default 5,
  grid_units text not null default 'ft',
  grid_color text not null default '#000000',
  grid_alpha real not null default 0.2,
  grid_visible boolean not null default true,
  global_light boolean not null default true,
  walls jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger maps_set_updated_at
  before update on maps
  for each row execute function set_updated_at();

create index maps_campaign_id_idx on maps (campaign_id);
create index maps_location_id_idx on maps (location_id);

create table map_tokens (
  id uuid primary key default gen_random_uuid(),
  map_id uuid not null references maps (id) on delete cascade,
  campaign_id uuid not null references campaigns (id) on delete cascade,
  character_id uuid references characters (id) on delete set null,
  npc_id uuid references npcs (id) on delete set null,
  name text not null,
  image_url text,
  color text,
  x real not null default 0,
  y real not null default 0,
  -- lato del token in celle (1 = medio, 2 = grande, ...)
  size real not null default 1,
  vision_enabled boolean not null default true,
  -- raggi in unità della griglia (es. piedi); null = illimitato
  vision_range real,
  darkvision_range real not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger map_tokens_set_updated_at
  before update on map_tokens
  for each row execute function set_updated_at();

create index map_tokens_map_id_idx on map_tokens (map_id);
create index map_tokens_campaign_id_idx on map_tokens (campaign_id);
