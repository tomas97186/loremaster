-- Fase E: aree d'effetto con tiro salvezza (incantesimi, soffi, azioni dei mostri).

create table combat_areas (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references combats (id) on delete cascade,
  campaign_id uuid not null references campaigns (id) on delete cascade,
  -- Chi la crea (null = area del DM senza creatura).
  caster_id uuid references combatants (id) on delete set null,
  user_id uuid references users (id) on delete set null,
  round integer not null,
  name text not null,
  -- Forma piazzata (pixel della mappa): { shape, origin, angle, size, width, aligned?, box? }.
  geometry jsonb not null,
  save_ability text not null,
  dc integer not null,
  damage_formula text not null,
  damage_total integer not null,
  damage_type text not null default '',
  on_save text not null default 'half' check (on_save in ('half', 'none')),
  manual boolean not null default false,
  -- Risorse da restituire se il DM annulla: slot ('slot' | 'pact'), livello, attacco o Azione/Bonus.
  slot_kind text,
  slot_level integer,
  cost text not null default 'action' check (cost in ('action', 'bonus', 'attack', 'none')),
  status text not null default 'pending' check (status in ('pending', 'applied', 'cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index combat_areas_combat_idx on combat_areas (combat_id, created_at desc);

create table combat_area_targets (
  id uuid primary key default gen_random_uuid(),
  area_id uuid not null references combat_areas (id) on delete cascade,
  combatant_id uuid not null references combatants (id) on delete cascade,
  save_bonus integer not null default 0,
  save_total integer,
  save_natural integer,
  -- app | manual (dadi fisici del giocatore) | dm
  save_source text,
  success boolean,
  -- Moltiplicatore suggerito dalle difese (0, 0.5, 1, 2).
  multiplier real not null default 1,
  damage_applied integer,
  unique (area_id, combatant_id)
);

create index combat_area_targets_area_idx on combat_area_targets (area_id);
