-- Modalità giocatore: account con nome utente, giocatori legati ai personaggi,
-- mappa "in gioco" per campagna, blocco movimenti e nebbia esplorata.

-- Gli account dei giocatori hanno un nome utente e possono non avere email.
alter table users add column username text;
alter table users alter column email drop not null;
create unique index users_username_key on users (lower(username));
alter table users add constraint users_identity_check check (email is not null or username is not null);

-- Invito per personaggio (link/QR generato dal DM). Rigenerabile; null = nessun invito attivo.
alter table characters add column invite_code text unique;

-- Un personaggio è giocato da un solo utente; un utente può giocare più personaggi.
create table campaign_players (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns (id) on delete cascade,
  user_id uuid not null references users (id) on delete cascade,
  character_id uuid not null unique references characters (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index campaign_players_user_id_idx on campaign_players (user_id);
create index campaign_players_campaign_id_idx on campaign_players (campaign_id);

alter table campaigns add column active_map_id uuid references maps (id) on delete set null;

alter table maps add column movement_locked boolean not null default false;
-- Maschera delle zone già esplorate dal gruppo: { cell, cols, rows, data (base64, 1 bit per cella) }.
alter table maps add column fog jsonb;
