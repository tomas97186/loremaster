-- Fase G: azioni dei mostri dal DM.

-- Usi delle azioni del mostro in questo combattimento:
--   { "action:fire-breath": 1, "spell:fireball": 2, … } (ricarica: 1 = da ricaricare).
alter table combatants add column action_uses jsonb not null default '{}'::jsonb;
-- Azioni leggendarie usate dall'inizio del suo ultimo turno.
alter table combatants add column legendary_used smallint not null default 0 check (legendary_used >= 0);

-- Uso da restituire se il DM annulla un effetto creato da un mostro:
--   { "useKey": "action:dominate-mind" | null, "legendary": true|false }
alter table combat_areas add column spend jsonb;
