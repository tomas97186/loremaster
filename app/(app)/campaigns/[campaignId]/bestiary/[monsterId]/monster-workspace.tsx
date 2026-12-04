"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, Copy, Pencil, Eye } from "lucide-react";
import { computeStatblock, statblockSubtitle, type Statblock } from "@/lib/rules/dnd5e";
import type { MapScale } from "@/lib/maps/scale";
import { useAutosave } from "@/lib/hooks/use-autosave";
import { AutosaveIndicator } from "@/components/ui/autosave-indicator";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ImageInput } from "@/components/ui/image-input";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { SubmitButton } from "@/components/ui/submit-button";
import { StatblockView } from "@/components/statblock/statblock-view";
import { StatblockEditor } from "@/components/statblock/statblock-editor";
import { useDmRoller } from "@/components/statblock/dm-roller";
import { deleteMonster, duplicateMonster, saveMonster } from "../actions";

interface MonsterData {
  id: string;
  name: string;
  source: "srd" | "homebrew";
  image_url: string | null;
  statblock: Statblock;
}

export function MonsterWorkspace({
  campaignId,
  monster,
  npcs,
  initiallyEditing,
  scale,
}: {
  campaignId: string;
  monster: MonsterData;
  npcs: { id: string; name: string }[];
  initiallyEditing: boolean;
  scale: MapScale;
}) {
  const [editing, setEditing] = useState(initiallyEditing);
  const [name, setName] = useState(monster.name);
  const [imageUrl, setImageUrl] = useState(monster.image_url ?? "");
  const [sb, setSb] = useState(monster.statblock);
  const [source, setSource] = useState(monster.source);
  const latest = useRef({ name, imageUrl, sb });
  const roller = useDmRoller(campaignId);

  const autosave = useAutosave(async () => {
    const v = latest.current;
    await saveMonster(campaignId, monster.id, {
      name: v.name.trim() || "Senza nome",
      image_url: v.imageUrl.trim() || null,
      statblock: v.sb,
    });
    setSource("homebrew");
  }, 800);

  const change = (patch: Partial<typeof latest.current>) => {
    latest.current = { ...latest.current, ...patch };
    if (patch.name !== undefined) setName(patch.name);
    if (patch.imageUrl !== undefined) setImageUrl(patch.imageUrl);
    if (patch.sb !== undefined) setSb(patch.sb);
    autosave.save(undefined as never);
  };

  const c = computeStatblock(sb);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Link
          href={`/campaigns/${campaignId}/bestiary`}
          className="inline-flex size-9 items-center justify-center rounded-lg text-text-muted hover:bg-surface-2 hover:text-text"
          aria-label="Torna al bestiario"
        >
          <ArrowLeft size={18} />
        </Link>
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="" className="size-12 rounded-full object-cover ring-2 ring-border" />
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-display text-2xl font-semibold text-text">{name || "Senza nome"}</h1>
            {source === "srd" ? <Badge tone="info">SRD 5.2</Badge> : <Badge tone="gold">Homebrew</Badge>}
          </div>
          <p className="text-sm text-text-muted">
            {statblockSubtitle(sb)} · GS {sb.cr} ({c.xp.toLocaleString("it-IT")} PE)
          </p>
        </div>
        <AutosaveIndicator status={autosave.status} />
        <Button type="button" variant={editing ? "primary" : "secondary"} size="sm" onClick={() => setEditing((e) => !e)}>
          {editing ? <Eye /> : <Pencil />}
          {editing ? "Fine modifica" : "Modifica"}
        </Button>
        <form action={duplicateMonster.bind(null, campaignId, monster.id)}>
          <SubmitButton size="sm" variant="secondary" pendingText="Copia…">
            <Copy />
            Duplica
          </SubmitButton>
        </form>
      </div>

      {editing ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div className="space-y-6">
            <section className="rounded-2xl border border-border bg-surface p-4 shadow-card">
              {source === "srd" ? (
                <p className="mb-3 rounded-lg bg-info/10 px-3 py-2 text-xs text-info">
                  Voce importata dalla SRD: modificandola diventa homebrew. L&apos;originale si può sempre riaggiungere dal
                  catalogo.
                </p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="monster-name" className="text-xs">
                    Nome
                  </Label>
                  <Input id="monster-name" value={name} maxLength={200} onChange={(e) => change({ name: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="monster-image" className="text-xs">
                    Immagine (anche per i token)
                  </Label>
                  <ImageInput
                    id="monster-image"
                    name="image_url"
                    defaultValue={imageUrl}
                    onValueChange={(v) => change({ imageUrl: v })}
                  />
                </div>
              </div>
            </section>
            <StatblockEditor value={sb} onChange={(next) => change({ sb: next })} />
          </div>
          <aside className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto">
            <div className="rounded-2xl border border-border bg-surface p-5 shadow-card">
              <p className="eyebrow mb-2 text-[10px]">Anteprima</p>
              <StatblockView name={name || "Senza nome"} statblock={sb} scale={scale} onRoll={roller.onRoll} compact />
            </div>
          </aside>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="rounded-2xl border border-border bg-surface p-5 shadow-card sm:p-6">
            <StatblockView name={name || "Senza nome"} statblock={sb} scale={scale} onRoll={roller.onRoll} />
          </div>
          <aside className="space-y-4">
            <div className="rounded-2xl border border-border bg-surface p-4 text-sm shadow-card">
              <h2 className="mb-2 font-display text-xs font-semibold uppercase tracking-wide text-text-muted">NPC basati su questo</h2>
              {npcs.length ? (
                <ul className="space-y-1">
                  {npcs.map((n) => (
                    <li key={n.id}>
                      <Link className="text-text hover:text-accent" href={`/campaigns/${campaignId}/npcs/${n.id}`}>
                        {n.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-text-muted">Nessuno. Dalla pagina di un NPC puoi usare questo mostro come modello.</p>
              )}
            </div>
            <p className="text-xs text-text-muted">
              Clic sui valori evidenziati per tirare: i tiri del DM partono segreti (si possono rendere pubblici).
            </p>
            <form action={deleteMonster.bind(null, campaignId, monster.id)}>
              <ConfirmSubmitButton
                size="sm"
                confirmMessage={`Eliminare "${name}" dal bestiario? I token già sulla mappa restano, senza blocco statistiche.`}
              >
                Elimina mostro
              </ConfirmSubmitButton>
            </form>
          </aside>
        </div>
      )}
      {roller.element}
    </div>
  );
}
