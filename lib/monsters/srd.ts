// Bestiario SRD 5.2 in bundle (data/srd/monsters.json, CC-BY-4.0: vedi
// data/srd/LICENSE.md). Letto dal disco una volta sola, solo lato server:
// l'app deve funzionare in rete locale anche senza internet.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { computeStatblock, readStatblock, type Statblock } from "@/lib/rules/dnd5e/statblock";

export interface SrdMonster {
  key: string;
  name: string;
  category: "monster" | "animal";
  statblock: Statblock;
}

/** Riga del catalogo (senza il testo del blocco), per elenchi e ricerca. */
export interface SrdIndexEntry {
  key: string;
  name: string;
  category: "monster" | "animal";
  cr: string;
  crValue: number;
  xp: number;
  type: string;
  size: string;
  ac: number;
  hp: number;
}

const g = globalThis as unknown as { __lmSrdMonsters?: Promise<Map<string, SrdMonster>> };

async function load(): Promise<Map<string, SrdMonster>> {
  const file = path.join(process.cwd(), "data", "srd", "monsters.json");
  const raw = JSON.parse(await readFile(file, "utf8")) as { key: string; name: string; category: string; statblock: unknown }[];
  return new Map(
    raw.map((m) => [
      m.key,
      {
        key: m.key,
        name: m.name,
        category: m.category === "animal" ? "animal" : "monster",
        statblock: readStatblock(m.statblock),
      },
    ]),
  );
}

function all() {
  g.__lmSrdMonsters ??= load().catch((err) => {
    g.__lmSrdMonsters = undefined;
    throw err;
  });
  return g.__lmSrdMonsters;
}

export async function srdMonster(key: string): Promise<SrdMonster | null> {
  return (await all()).get(key) ?? null;
}

export async function srdIndex(): Promise<SrdIndexEntry[]> {
  return [...(await all()).values()].map((m) => {
    const c = computeStatblock(m.statblock);
    return {
      key: m.key,
      name: m.name,
      category: m.category,
      cr: m.statblock.cr,
      crValue: c.crValue,
      xp: c.xp,
      type: m.statblock.type,
      size: m.statblock.size,
      ac: m.statblock.ac,
      hp: m.statblock.hp.average,
    };
  });
}
