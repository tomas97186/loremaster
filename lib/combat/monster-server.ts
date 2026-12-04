// Azioni dei mostri lato server (Fase G): risoluzione della voce del blocco
// e consumo di usi, azioni leggendarie e tipo di azione. Da chiamare dentro
// mutateCombat, dopo aver verificato i permessi del DM.

import { CombatError, monsterSpellInfo, type CombatTx } from "./server";
import { resolveMove, spendProblem, type Spend } from "./monster";
import type { DmCombatant } from "./types";

/** Mostro, voce e cosa fa: errore se non c'è o non ha statistiche. */
export async function moveOf(campaignId: string, combatants: DmCombatant[], casterId: string, via: string, spell: string | null) {
  const caster = combatants.find((c) => c.id === casterId);
  if (!caster?.monster) throw new CombatError("Partecipante senza blocco statistiche.");
  const spells = await monsterSpellInfo(campaignId, [caster]);
  const r = resolveMove(caster.monster, via, spell, spells);
  if (!r) throw new CombatError("Azione non trovata nel blocco statistiche.");
  return { caster, ...r };
}

/** Uso da restituire se l'effetto viene annullato. */
export interface SpendRecord {
  useKey: string | null;
  legendary: boolean;
}

/** Scala usi, azioni leggendarie e il tipo di azione (Azione, bonus, reazione). */
export async function spend(tx: CombatTx, caster: DmCombatant, s: Spend): Promise<SpendRecord> {
  const c = tx.combatants.find((x) => x.id === caster.id)!;
  const problem = spendProblem(c.monster!, s, { uses: c.action_uses, legendaryUsed: c.legendary_used });
  if (problem) throw new CombatError(problem);
  const uses = { ...c.action_uses };
  if (s.useKey) uses[s.useKey] = (uses[s.useKey] ?? 0) + 1;
  const flag = s.group === "action" ? "action_used" : s.group === "bonus" ? "bonus_used" : s.group === "reaction" ? "reaction_used" : null;
  await tx.client.query(
    `update combatants set action_uses = $2, legendary_used = legendary_used + $3${flag ? `, ${flag} = true` : ""} where id = $1`,
    [c.id, JSON.stringify(uses), s.group === "legendary" ? 1 : 0],
  );
  c.action_uses = uses;
  if (s.group === "legendary") c.legendary_used += 1;
  return { useKey: s.useKey, legendary: s.group === "legendary" };
}


/** Restituisce un uso (effetto annullato dal DM). */
export async function refundSpend(tx: CombatTx, casterId: string, record: SpendRecord) {
  const c = tx.combatants.find((x) => x.id === casterId);
  if (!c) return;
  const uses = { ...c.action_uses };
  if (record.useKey && uses[record.useKey]) {
    uses[record.useKey] -= 1;
    if (uses[record.useKey] <= 0) delete uses[record.useKey];
  }
  await tx.client.query("update combatants set action_uses = $2, legendary_used = greatest(0, legendary_used - $3) where id = $1", [
    c.id,
    JSON.stringify(uses),
    record.legendary ? 1 : 0,
  ]);
  c.action_uses = uses;
}

// ---------------------------------------------------------------------------

/** Scala l'uso di un'area presa dal blocco; restituisce cosa restituire se annullata. */
export async function spendMonsterArea(tx: CombatTx, campaignId: string, casterId: string, via: string, spell: string | null) {
  const { caster, move, spend: s } = await moveOf(campaignId, tx.combatants, casterId, via, spell);
  if (move.kind !== "area") throw new CombatError("Questa azione non è un'area.");
  const record = await spend(tx, caster, s);
  if (move.concentration) await tx.client.query("update combatants set concentration = $2 where id = $1", [caster.id, move.concentration]);
  return record;
}
