"use client";

import { useEffect, useRef } from "react";
import type { PublicCombatState, PublicCombatant } from "@/lib/combat/types";
import { HP_STATUS_LABEL } from "@/lib/rules/dnd5e/hp";
import { cn } from "@/lib/utils";

const STATUS_RING: Record<string, string> = {
  unhurt: "ring-emerald-400/70",
  wounded: "ring-amber-300/80",
  bloodied: "ring-red-500/90",
  down: "ring-white/20",
  dead: "ring-white/10",
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function Portrait({ c, size }: { c: PublicCombatant; size: number }) {
  const ring = c.status ? STATUS_RING[c.status] : "ring-white/25";
  const style = { width: size, height: size, fontSize: size * 0.36 };
  return c.image_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={c.image_url} alt="" style={style} className={cn("shrink-0 rounded-full object-cover ring-2", ring, c.defeated && "grayscale")} />
  ) : (
    <span
      style={{ ...style, background: c.color ?? (c.party ? "#2563eb" : "#7a4a2a") }}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-2", ring, c.defeated && "grayscale")}
    >
      {initials(c.name)}
    </span>
  );
}

/**
 * Ordine d'iniziativa per telefoni e proiettore: solo partecipanti rivelati,
 * PF numerici solo per il gruppo, stato descrittivo per gli altri.
 */
export function InitiativeBar({ state, variant }: { state: PublicCombatState; variant: "phone" | "table" }) {
  const combat = state.combat;
  const listRef = useRef<HTMLOListElement>(null);

  // Tiene in vista il turno attuale.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>("[data-current='true']");
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [combat?.current_turn]);

  if (!combat) return null;
  const table = variant === "table";
  const size = table ? 56 : 34;

  return (
    <div className={cn("flex items-center gap-2", table ? "gap-4" : "")}>
      <div className={cn("shrink-0 text-center leading-tight", table ? "w-20" : "w-11")}>
        <p className={cn("uppercase tracking-wide text-white/55", table ? "text-sm" : "text-[9px]")}>
          {combat.status === "setup" ? "Iniziativa" : "Round"}
        </p>
        <p className={cn("font-display font-bold tabular-nums", table ? "text-4xl" : "text-lg")}>
          {combat.status === "setup" ? "…" : combat.round}
        </p>
      </div>
      <ol ref={listRef} className={cn("flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]", table ? "gap-3 py-2" : "gap-1.5 py-1")}>
        {state.order.map((turn) => {
          const current = turn.key === combat.current_turn;
          return (
            <li
              key={turn.key}
              data-current={current}
              className={cn(
                "flex shrink-0 items-center rounded-2xl transition-all",
                table ? "gap-2 px-3 py-2" : "gap-1 px-1.5 py-1",
                current ? "bg-emerald-500/25 ring-2 ring-emerald-400" : "bg-white/5",
                turn.members.every((m) => m.defeated) && "opacity-40",
              )}
            >
              {turn.members.slice(0, table ? 4 : 3).map((m) => (
                <div key={m.id} className="flex items-center gap-2" title={m.status ? `${m.name} · ${HP_STATUS_LABEL[m.status]}` : m.name}>
                  <Portrait c={m} size={size} />
                  {table || turn.members.length === 1 ? (
                    <div className={cn("min-w-0", table ? "max-w-44" : "max-w-24")}>
                      <p className={cn("truncate font-semibold", table ? "text-lg" : "text-[11px]", m.mine && "text-sky-300", m.defeated && "line-through")}>
                        {m.name}
                      </p>
                      <p className={cn("truncate text-white/60", table ? "text-sm" : "text-[10px]")}>
                        {m.hp ? `${m.hp.current}/${m.hp.max} PF` : m.status ? HP_STATUS_LABEL[m.status] : ""}
                        {turn.initiative != null && table ? ` · ${turn.initiative}` : ""}
                      </p>
                    </div>
                  ) : null}
                </div>
              ))}
              {turn.members.length > (table ? 4 : 3) ? (
                <span className={cn("text-white/60", table ? "text-base" : "text-[11px]")}>+{turn.members.length - (table ? 4 : 3)}</span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Ordine d'iniziativa in verticale (pannello del telefono): un turno per riga,
 * i gruppi di mostri con tutti i membri, PF numerici solo per il gruppo.
 */
export function InitiativeList({ state }: { state: PublicCombatState }) {
  const combat = state.combat;
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>("[data-current='true']");
    el?.scrollIntoView({ block: "center" });
  }, [combat?.current_turn]);

  if (!combat) return null;
  if (state.order.length === 0) return <p className="py-6 text-center text-sm text-white/55">Nessun partecipante visibile.</p>;

  return (
    <ol ref={listRef} className="space-y-1.5">
      {state.order.map((turn, i) => {
        const current = turn.key === combat.current_turn;
        return (
          <li
            key={turn.key}
            data-current={current}
            className={cn(
              "flex items-center gap-3 rounded-2xl px-3 py-2",
              current ? "bg-emerald-500/20 ring-2 ring-emerald-400" : "bg-white/5",
              turn.members.every((m) => m.defeated) && "opacity-40",
            )}
          >
            <span
              className={cn(
                "w-7 shrink-0 text-center font-display text-lg font-bold tabular-nums",
                current ? "text-emerald-300" : "text-white/55",
              )}
              title="Iniziativa"
            >
              {turn.initiative ?? "–"}
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              {turn.members.map((m) => (
                <div key={m.id} className="flex items-center gap-2.5">
                  <Portrait c={m} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm font-semibold", m.mine && "text-sky-300", m.defeated && "line-through")}>
                      {m.name}
                    </p>
                    {m.hp || m.status || m.defeated ? (
                      <p className="truncate text-xs text-white/55">
                        {m.hp ? `${m.hp.current}/${m.hp.max} PF` : m.defeated ? "Sconfitto" : m.status ? HP_STATUS_LABEL[m.status] : ""}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            {current ? (
              <span className="shrink-0 rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-bold uppercase text-black">Turno</span>
            ) : (
              <span className="sr-only">{i + 1}°</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
