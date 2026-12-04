"use client";

import { useState } from "react";
import { Link2, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSheet } from "./sheet-context";
import { Empty, NumberField, SectionTitle, SmallButton, Stepper, TextField, inputBase } from "./fields";
import { Labeled } from "./summary-section";

const COINS = [
  { key: "pp", label: "mp", title: "Monete di platino" },
  { key: "gp", label: "mo", title: "Monete d'oro" },
  { key: "ep", label: "me", title: "Monete di electrum" },
  { key: "sp", label: "ma", title: "Monete d'argento" },
  { key: "cp", label: "mr", title: "Monete di rame" },
] as const;

export function InventorySection() {
  const { ch, editing, ops, state, role } = useSheet();
  const inv = ch.sheet.inventory;
  const set = (id: string, field: string, value: unknown) => ops([{ op: "set", path: ["inventory", id, field], value }]);
  const [adding, setAdding] = useState(false);

  return (
    <div>
      <SectionTitle>Monete</SectionTitle>
      <div className="grid grid-cols-5 gap-1.5">
        {COINS.map((c) => (
          <Labeled key={c.key} label={c.label} center>
            <NumberField
              ariaLabel={c.title}
              value={ch.sheet.coins[c.key]}
              min={0}
              max={9_999_999}
              onCommit={(v) => void ops([{ op: "set", path: ["coins", c.key], value: v ?? 0 }])}
            />
          </Labeled>
        ))}
      </div>

      <SectionTitle
        action={
          adding ? null : (
            <SmallButton onClick={() => setAdding(true)}>
              <Plus /> Oggetto
            </SmallButton>
          )
        }
      >
        Equipaggiamento
      </SectionTitle>
      {adding ? (
        <NewItemForm
          onCancel={() => setAdding(false)}
          onAdd={async (value) => {
            if (await ops([{ op: "add", list: "inventory", value }])) setAdding(false);
          }}
        />
      ) : null}
      {inv.length === 0 && !adding ? <Empty>Zaino vuoto.</Empty> : null}
      <div className="space-y-1.5">
        {inv.map((it) => {
          const linked = it.itemId ? state.items.find((x) => x.id === it.itemId) : null;
          return editing ? (
            <div key={it.id} className="space-y-2 rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-border">
              <div className="flex gap-2">
                <TextField ariaLabel="Nome" value={it.name} onCommit={(v) => void set(it.id, "name", v)} />
                <SmallButton tone="danger" ariaLabel="Rimuovi" onClick={() => void ops([{ op: "remove", list: "inventory", id: it.id }])}>
                  <Trash2 />
                </SmallButton>
              </div>
              <TextField value={it.notes} maxLength={500} onCommit={(v) => void set(it.id, "notes", v)} placeholder="Note" />
              {role === "dm" ? (
                <select
                  value={it.itemId ?? ""}
                  onChange={(e) => void set(it.id, "itemId", e.target.value || null)}
                  className="h-9 w-full rounded-lg border border-border bg-surface-2/60 px-2 text-sm text-text"
                  aria-label="Oggetto della campagna collegato"
                >
                  <option value="">Non collegato a un oggetto della campagna</option>
                  {state.items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          ) : (
            <div key={it.id} className="flex items-center gap-2 rounded-xl bg-surface-2/60 py-1 pl-2.5 pr-1 ring-1 ring-border">
              <button
                type="button"
                aria-pressed={it.equipped}
                onClick={() => void set(it.id, "equipped", !it.equipped)}
                className={cn(
                  "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase",
                  it.equipped ? "bg-accent-soft text-accent-strong" : "text-text-muted ring-1 ring-border",
                )}
              >
                {it.equipped ? "In uso" : "Zaino"}
              </button>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-sm font-medium">
                  {it.name}
                  {linked && role === "dm" ? <Link2 size={12} className="shrink-0 text-info" aria-label={`Collegato a ${linked.name}`} /> : null}
                </p>
                {it.notes ? <p className="truncate text-xs text-text-muted">{it.notes}</p> : null}
              </div>
              <Stepper value={it.quantity} min={0} max={9999} onChange={(v) => void set(it.id, "quantity", v)} label="Quantità" />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Nuovo oggetto: si inseriscono i dati prima di aggiungerlo allo zaino. */
function NewItemForm({
  onAdd,
  onCancel,
}: {
  onAdd: (value: { name: string; quantity: number; notes: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const qty = Number(quantity);
  const valid = name.trim() !== "" && Number.isInteger(qty) && qty >= 1 && qty <= 9999;

  return (
    <form
      className="mb-2 space-y-2 rounded-xl bg-surface-2/60 p-2.5 ring-1 ring-accent/40"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        try {
          await onAdd({ name: name.trim(), quantity: qty, notes: notes.trim() });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-2">
        <input
          autoFocus
          aria-label="Nome dell'oggetto"
          placeholder="Nome dell'oggetto"
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          className={cn(inputBase, "h-10 text-sm")}
        />
        <input
          inputMode="numeric"
          aria-label="Quantità"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
          className={cn(inputBase, "h-10 w-16 shrink-0 text-center text-sm")}
        />
      </div>
      <input
        aria-label="Note"
        placeholder="Note (facoltative)"
        value={notes}
        maxLength={500}
        onChange={(e) => setNotes(e.target.value)}
        className={cn(inputBase, "h-10 text-sm")}
      />
      <div className="flex justify-end gap-2">
        <SmallButton onClick={onCancel}>Annulla</SmallButton>
        <button
          type="submit"
          disabled={!valid || busy}
          className="h-9 rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent active:scale-95 disabled:opacity-50"
        >
          Aggiungi
        </button>
      </div>
    </form>
  );
}
