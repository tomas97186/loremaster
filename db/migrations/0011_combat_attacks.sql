-- Fase D: attacchi dei giocatori dal telefono, confermati dal DM.

-- Attacchi già fatti nell'Azione di Attacco del turno (Attacco Extra).
alter table combatants add column attacks_used integer not null default 0 check (attacks_used >= 0);

create table combat_attacks (
  id uuid primary key default gen_random_uuid(),
  combat_id uuid not null references combats (id) on delete cascade,
  campaign_id uuid not null references campaigns (id) on delete cascade,
  attacker_id uuid not null references combatants (id) on delete cascade,
  target_id uuid not null references combatants (id) on delete cascade,
  user_id uuid references users (id) on delete set null,
  round integer not null,
  attack_name text not null,
  -- normal | advantage | disadvantage (dopo lo svantaggio automatico a gittata lunga)
  mode text not null,
  long_range boolean not null default false,
  to_hit_total integer not null,
  to_hit_natural integer,
  to_hit_formula text not null,
  -- CA del bersaglio al momento dell'attacco (solo DM).
  target_ac integer,
  suggested_hit boolean,
  critical boolean not null default false,
  damage_formula text not null,
  damage_total integer not null,
  damage_type text not null default '',
  -- Moltiplicatore suggerito dalle difese del bersaglio (0, 0.5, 1, 2).
  multiplier real not null default 1,
  manual boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'hit', 'miss', 'cancelled')),
  damage_applied integer,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index combat_attacks_combat_idx on combat_attacks (combat_id, created_at desc);
create index combat_attacks_pending_idx on combat_attacks (combat_id) where status = 'pending';
