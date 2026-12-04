"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Pencil, Eye, Plus, Swords, Trash2 } from "lucide-react";
import { emptyStatblock, readStatblock, statblockSubtitle, type Statblock } from "@/lib/rules/dnd5e";
import type { MapScale } from "@/lib/maps/scale";
import { useAutosave } from "@/lib/hooks/use-autosave";
import { AutosaveIndicator } from "@/components/ui/autosave-indicator";
import { Panel } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label, Select } from "@/components/ui/field";
import { StatblockView } from "@/components/statblock/statblock-view";
import { StatblockEditor } from "@/components/statblock/statblock-editor";
import { useDmRoller } from "@/components/statblock/dm-roller";
import { saveNpcStats } from "../actions";

interface MonsterChoice {
  id: string;
  name: string;
  statblock: unknown;
}

/**
 * Statistiche di un NPC: un modello del bestiario ("Guardia" con un nome)
 * oppure un blocco proprio, che ha la precedenza sul modello.
 */
export function NpcStats({
  campaignId,
  npcId,
  npcName,
  initialMonsterId,
  initialStatblock,
  monsters,
  scale,
}: {
  campaignId: string;
  npcId: string;
  npcName: string;
  initialMonsterId: string | null;
  initialStatblock: unknown | null;
  monsters: MonsterChoice[];
  scale: MapScale;
}) {
  const [monsterId, setMonsterId] = useState(initialMonsterId);
  const [own, setOwn] = useState<Statblock | null>(initialStatblock ? readStatblock(initialStatblock) : null);
  const [editing, setEditing] = useState(false);
  const pending = useRef<{ monster_id?: string | null; statblock?: Statblock | null }>({});
  const roller = useDmRoller(campaignId);

  const autosave = useAutosave(async () => {
    const patch = pending.current;
    pending.current = {};
    await saveNpcStats(campaignId, npcId, patch);
  }, 700);

  const queue = (patch: { monster_id?: string | null; statblock?: Statblock | null }, now = false) => {
    pending.current = { ...pending.current, ...patch };
    if (now) autosave.saveNow(undefined as never);
    else autosave.save(undefined as never);
  };

  const model = monsters.find((m) => m.id === monsterId);
  const modelSb = model ? readStatblock(model.statblock) : null;
  const effective = own ?? modelSb;

  return (
    <Panel
      icon={Swords}
      title="Statistiche"
      actions={
        <div className="flex items-center gap-2">
          <AutosaveIndicator status={autosave.status} />
          {own ? (
            <Button type="button" size="sm" variant={editing ? "primary" : "secondary"} onClick={() => setEditing((e) => !e)}>
              {editing ? <Eye /> : <Pencil />}
              {editing ? "Fine" : "Modifica"}
            </Button>
          ) : null}
        </div>
      }
    >
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <Label htmlFor="npc-model" className="text-xs">
            Modello dal bestiario
          </Label>
          <Select
            id="npc-model"
            value={monsterId ?? ""}
            onChange={(e) => {
              const v = e.target.value || null;
              setMonsterId(v);
              queue({ monster_id: v }, true);
            }}
          >
            <option value="">Nessuno</option>
            {monsters.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </div>
        {own ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-10"
            onClick={() => {
              if (!window.confirm("Eliminare il blocco proprio? L'NPC userà il modello (se c'è).")) return;
              setOwn(null);
              setEditing(false);
              queue({ statblock: null }, true);
            }}
          >
            <Trash2 /> Togli blocco proprio
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-10"
            onClick={() => {
              const sb = modelSb ? structuredClone(modelSb) : emptyStatblock();
              setOwn(sb);
              setEditing(true);
              queue({ statblock: sb }, true);
            }}
          >
            <Plus /> {modelSb ? "Personalizza (copia il modello)" : "Crea blocco proprio"}
          </Button>
        )}
      </div>
      {monsters.length === 0 && !own ? (
        <p className="mb-3 text-xs text-text-muted">
          Il bestiario è vuoto:{" "}
          <Link className="text-accent hover:underline" href={`/campaigns/${campaignId}/bestiary`}>
            aggiungi un mostro dalla SRD
          </Link>{" "}
          (es. Guard, Noble, Mage) per usarlo come modello.
        </p>
      ) : null}

      {own && editing ? (
        <StatblockEditor
          value={own}
          onChange={(next) => {
            setOwn(next);
            queue({ statblock: next });
          }}
        />
      ) : effective ? (
        <>
          <p className="mb-2 text-xs text-text-muted">
            {own ? "Blocco proprio" : `Dal modello "${model?.name}"`} · {statblockSubtitle(effective)}
          </p>
          <StatblockView name={npcName} statblock={effective} scale={scale} onRoll={roller.onRoll} header={<span />} />
        </>
      ) : (
        <p className="text-sm text-text-muted">
          Nessuna statistica: scegli un modello o crea un blocco proprio per usare l&apos;NPC in combattimento.
        </p>
      )}
      {roller.element}
    </Panel>
  );
}
