// Compendio incantesimi lato server: SRD 5.2 dal disco (data/srd/spells.json,
// CC-BY-4.0: vedi data/srd/LICENSE.md) più la libreria della campagna.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { getPool } from "@/lib/db/pool";
import { CompendiumSpellSchema, toIndexEntry, type CompendiumSpell, type SpellIndexEntry } from "./catalog";

const g = globalThis as unknown as { __lmSrdSpells?: Promise<Map<string, CompendiumSpell>> };

async function load(): Promise<Map<string, CompendiumSpell>> {
  const file = path.join(process.cwd(), "data", "srd", "spells.json");
  const raw = JSON.parse(await readFile(file, "utf8")) as ({ key: string } & Record<string, unknown>)[];
  return new Map(raw.map((s) => [s.key, CompendiumSpellSchema.parse(s)]));
}

function srdAll() {
  g.__lmSrdSpells ??= load().catch((err) => {
    g.__lmSrdSpells = undefined;
    throw err;
  });
  return g.__lmSrdSpells;
}

export async function srdSpellIndex(): Promise<SpellIndexEntry[]> {
  return [...(await srdAll()).entries()].map(([key, s]) => toIndexEntry(`srd:${key}`, "srd", s));
}

/** Legge campaign_spells.data tollerando voci incomplete. */
export function readCampaignSpell(row: { name: string; level: number; data: unknown }): CompendiumSpell {
  const base = row.data && typeof row.data === "object" ? (row.data as Record<string, unknown>) : {};
  const parsed = CompendiumSpellSchema.safeParse({ ...base, name: row.name, level: row.level });
  return parsed.success ? parsed.data : CompendiumSpellSchema.parse({ name: row.name || "Incantesimo", level: row.level });
}

export async function campaignSpellIndex(campaignId: string): Promise<SpellIndexEntry[]> {
  const { rows } = await getPool().query<{ id: string; name: string; level: number; data: unknown }>(
    "select id, name, level, data from campaign_spells where campaign_id = $1 order by level, name",
    [campaignId],
  );
  return rows.map((r) => toIndexEntry(`camp:${r.id}`, "campaign", readCampaignSpell(r)));
}

/** Voce completa (con descrizione) da un riferimento "srd:…" o "camp:…". */
export async function spellByRef(campaignId: string, ref: string): Promise<CompendiumSpell | null> {
  if (ref.startsWith("srd:")) return (await srdAll()).get(ref.slice(4)) ?? null;
  const id = ref.startsWith("camp:") ? ref.slice(5) : null;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { rows } = await getPool().query<{ name: string; level: number; data: unknown }>(
    "select name, level, data from campaign_spells where id = $1 and campaign_id = $2",
    [id, campaignId],
  );
  return rows[0] ? readCampaignSpell(rows[0]) : null;
}

/**
 * Incantesimi per nome inglese (minuscolo), come li citano i blocchi dei mostri:
 * prima la libreria della campagna (per nome inglese o italiano), poi la SRD.
 */
export async function spellsByEnglishName(campaignId: string, names: string[]): Promise<Map<string, SpellIndexEntry>> {
  const wanted = new Set(names.map((n) => n.trim().toLowerCase()));
  const out = new Map<string, SpellIndexEntry>();
  for (const s of await campaignSpellIndex(campaignId)) {
    for (const n of [s.nameEn, s.name]) {
      const k = n.trim().toLowerCase();
      if (k && wanted.has(k) && !out.has(k)) out.set(k, s);
    }
  }
  for (const s of await srdSpellIndex()) {
    const k = s.nameEn.trim().toLowerCase();
    if (wanted.has(k) && !out.has(k)) out.set(k, s);
  }
  return out;
}
