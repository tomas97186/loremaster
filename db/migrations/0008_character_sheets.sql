-- Fase A: scheda del personaggio (D&D 2024 / SRD 5.2), registro modifiche e tiri di dado.

-- Scheda completa (solo gli input; i valori derivati si calcolano in lib/rules/dnd5e).
-- '{}' = scheda mai aperta: alla prima lettura si parte da razza/classe/livello.
alter table characters add column sheet jsonb not null default '{}'::jsonb;

-- Campi letti e scritti dal combattimento: colonne vere, aggiornate in modo atomico.
alter table characters
  add column hp_current integer not null default 10 check (hp_current >= 0),
  add column hp_max integer not null default 10 check (hp_max >= 0),
  add column hp_temp integer not null default 0 check (hp_temp >= 0),
  add column armor_class integer not null default 10 check (armor_class between 0 and 99),
  add column speed integer not null default 6 check (speed between 0 and 200),
  add column initiative_bonus integer not null default 0,
  add column conditions text[] not null default '{}',
  add column exhaustion smallint not null default 0 check (exhaustion between 0 and 6),
  add column heroic_inspiration boolean not null default false,
  add column death_saves jsonb not null default '{"successes":0,"failures":0}'::jsonb;

comment on column characters.speed is 'Velocità in caselle (6 = 9 m / 30 ft)';
comment on column characters.initiative_bonus is 'Bonus d''iniziativa calcolato dalla scheda (senza indebolimento)';

-- Registro delle modifiche alla scheda e dei riposi (chi, cosa, quando).
create table character_log (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references characters (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  kind text not null,
  diff jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index character_log_character_idx on character_log (character_id, created_at desc);

-- Registro dei tiri di dado.
create table rolls (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  character_id uuid references characters (id) on delete set null,
  formula text not null,
  total integer not null,
  detail jsonb not null default '{}'::jsonb,
  reason text,
  visibility text not null default 'public' check (visibility in ('public', 'dm')),
  created_at timestamptz not null default now()
);

create index rolls_campaign_idx on rolls (campaign_id, created_at desc);
