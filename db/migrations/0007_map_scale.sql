-- Scala delle mappe: impostata nella campagna (predefinita 1,5 m per casella),
-- con eventuale sovrascrittura per singola mappa (null = usa quella della campagna).

alter table campaigns add column grid_distance real not null default 1.5 check (grid_distance > 0);
alter table campaigns add column grid_units text not null default 'm' check (grid_units in ('m', 'ft'));

-- La vista dei token passa da "unità di misura" a "caselle", così non dipende
-- dalla scala (es. scurovisione 60 ft = 12 caselle = 18 m).
update map_tokens t
   set vision_range = t.vision_range / greatest(m.grid_distance, 0.0001),
       darkvision_range = t.darkvision_range / greatest(m.grid_distance, 0.0001)
  from maps m
 where m.id = t.map_id;

comment on column map_tokens.vision_range is 'Raggio visivo in caselle (null = illimitato)';
comment on column map_tokens.darkvision_range is 'Scurovisione in caselle';

alter table maps
  alter column grid_distance drop not null,
  alter column grid_distance drop default,
  alter column grid_units drop not null,
  alter column grid_units drop default;

-- Le mappe con il vecchio valore predefinito (5 ft) seguono ora la scala della campagna.
update maps set grid_distance = null, grid_units = null where grid_distance = 5 and grid_units = 'ft';
