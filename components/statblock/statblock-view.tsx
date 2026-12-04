"use client";

// Blocco statistiche nel layout classico 5e (formato 2024). Ogni valore con un
// dado è cliccabile se c'è `onRoll`: tiri salvezza, prove, iniziativa,
// attacchi e danni scritti nel testo delle azioni.

import { Fragment, type ReactNode } from "react";
import {
  ABILITIES,
  ABILITY_LABEL,
  STATBLOCK_LIST_LABEL,
  computeStatblock,
  formatModifier,
  parseRollText,
  rechargeThreshold,
  statblockSubtitle,
  type Statblock,
  type StatblockEntry,
  type StatblockList,
} from "@/lib/rules/dnd5e";
import type { RollRequest } from "@/components/sheet/roll-dialog";
import { formatDistance, type MapScale } from "@/lib/maps/scale";
import { cn } from "@/lib/utils";

export type StatblockRoll = (req: RollRequest) => void;

const fmt = new Intl.NumberFormat("it-IT");

/** Piedi → unità della campagna (5 ft = una casella). */
function distance(feet: number, scale: MapScale | undefined) {
  if (!scale || scale.units === "ft") return `${fmt.format(feet)} ft`;
  return formatDistance((feet / 5) * scale.distance, scale.units);
}

export function StatblockView({
  name,
  statblock: sb,
  onRoll,
  scale,
  compact,
  className,
  header,
}: {
  name: string;
  statblock: Statblock;
  onRoll?: StatblockRoll;
  /** Scala della campagna: velocità e sensi nell'unità del tavolo. */
  scale?: MapScale;
  /** Versione stretta (pannello dell'editor della mappa). */
  compact?: boolean;
  className?: string;
  /** Contenuto al posto dell'intestazione con il nome (es. nel pannello token). */
  header?: ReactNode;
}) {
  const c = computeStatblock(sb);
  const roll = (req: RollRequest) => onRoll?.({ ...req, label: `${name} · ${req.label}` });

  const speeds = [
    distance(sb.speed.walk, scale),
    sb.speed.fly ? `volare ${distance(sb.speed.fly, scale)}${sb.speed.hover ? " (fluttuare)" : ""}` : null,
    sb.speed.swim ? `nuotare ${distance(sb.speed.swim, scale)}` : null,
    sb.speed.climb ? `scalare ${distance(sb.speed.climb, scale)}` : null,
    sb.speed.burrow ? `scavare ${distance(sb.speed.burrow, scale)}` : null,
  ].filter(Boolean);

  const senses = [
    sb.senses.blindsight ? `vista cieca ${distance(sb.senses.blindsight, scale)}` : null,
    sb.senses.darkvision ? `scurovisione ${distance(sb.senses.darkvision, scale)}` : null,
    sb.senses.tremorsense ? `percezione tellurica ${distance(sb.senses.tremorsense, scale)}` : null,
    sb.senses.truesight ? `vista pura ${distance(sb.senses.truesight, scale)}` : null,
    sb.senses.other || null,
    `Percezione passiva ${c.passivePerception}`,
  ].filter(Boolean);

  const languages = [sb.languages || "—", sb.telepathy ? `telepatia ${distance(sb.telepathy, scale)}` : null]
    .filter(Boolean)
    .join("; ");

  return (
    <div className={cn("statblock text-sm leading-relaxed text-text", className)}>
      {header ?? (
        <div className="mb-2">
          <h2 className={cn("font-display font-bold leading-tight text-accent-strong", compact ? "text-lg" : "text-2xl")}>
            {name}
          </h2>
          <p className="text-[13px] italic text-text-muted">{statblockSubtitle(sb)}</p>
        </div>
      )}
      <Rule />

      <div className={cn("grid gap-x-4", compact ? "grid-cols-1" : "sm:grid-cols-2")}>
        <Line label="CA">
          {sb.ac}
          {sb.acNote ? <span className="text-text-muted"> ({sb.acNote})</span> : null}
        </Line>
        <Line label="Iniziativa">
          <RollChip
            enabled={!!onRoll}
            onClick={() => roll({ type: "d20", label: "Iniziativa", modifier: c.initiative })}
          >
            {formatModifier(c.initiative)}
          </RollChip>{" "}
          <span className="text-text-muted">({10 + c.initiative})</span>
        </Line>
        <Line label="PF">
          {sb.hp.average}
          {sb.hp.formula ? (
            <>
              {" "}
              (
              <RollChip
                enabled={!!onRoll}
                onClick={() => roll({ type: "plain", label: "Punti ferita", formula: sb.hp.formula })}
              >
                {sb.hp.formula}
              </RollChip>
              )
            </>
          ) : null}
        </Line>
        <Line label="Velocità">{speeds.join(", ")}</Line>
      </div>
      <Rule />

      {/* caratteristiche 2024: punteggio, modificatore e tiro salvezza */}
      <div className={cn("grid gap-1.5", compact ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-6")}>
        {ABILITIES.map((a) => (
          <div key={a} className="rounded-lg bg-surface-2/70 px-1 py-1.5 text-center ring-1 ring-border">
            <div className="text-[11px] font-bold tracking-wide text-text-muted">{ABILITY_LABEL[a].short}</div>
            <div className="font-display text-lg font-semibold leading-tight">{sb.abilities[a]}</div>
            <div className="mt-0.5 flex justify-center gap-1 text-[12px]">
              <RollChip
                enabled={!!onRoll}
                title={`Prova di ${ABILITY_LABEL[a].long}`}
                onClick={() => roll({ type: "d20", label: `Prova di ${ABILITY_LABEL[a].long}`, modifier: c.modifiers[a] })}
              >
                {formatModifier(c.modifiers[a])}
              </RollChip>
              <RollChip
                enabled={!!onRoll}
                title={`Tiro salvezza su ${ABILITY_LABEL[a].long}`}
                className={sb.saves[a] != null ? "font-bold" : "opacity-80"}
                onClick={() => roll({ type: "d20", label: `TS ${ABILITY_LABEL[a].long}`, modifier: c.saves[a] })}
              >
                {formatModifier(c.saves[a])}
              </RollChip>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-text-muted">Per ogni caratteristica: modificatore · tiro salvezza.</p>
      <Rule />

      {c.skills.length ? (
        <Line label="Abilità">
          {c.skills.map((s, i) => (
            <Fragment key={s.key}>
              {i > 0 ? ", " : null}
              {s.label}{" "}
              <RollChip enabled={!!onRoll} onClick={() => roll({ type: "d20", label: s.label, modifier: s.bonus })}>
                {formatModifier(s.bonus)}
              </RollChip>
            </Fragment>
          ))}
        </Line>
      ) : null}
      {sb.vulnerabilities ? <Line label="Vulnerabilità">{sb.vulnerabilities}</Line> : null}
      {sb.resistances ? <Line label="Resistenze">{sb.resistances}</Line> : null}
      {sb.immunities ? <Line label="Immunità">{sb.immunities}</Line> : null}
      {sb.conditionImmunities ? <Line label="Immunità alle condizioni">{sb.conditionImmunities}</Line> : null}
      <Line label="Sensi">{senses.join(", ")}</Line>
      <Line label="Linguaggi">{languages}</Line>
      <Line label="GS">
        {sb.cr}{" "}
        <span className="text-text-muted">
          (PE {fmt.format(c.xp)}; BC {formatModifier(c.proficiencyBonus)})
        </span>
      </Line>

      {(["traits", "actions", "bonusActions", "reactions", "legendaryActions"] as StatblockList[]).map((list) =>
        sb[list].length ? (
          <section key={list} className="mt-3">
            <h3 className="mb-1 border-b border-accent/40 font-display text-base font-semibold text-accent-strong">
              {STATBLOCK_LIST_LABEL[list]}
            </h3>
            {list === "legendaryActions" ? (
              <p className="mb-1.5 text-[13px] italic text-text-muted">
                Usi di azioni leggendarie: {sb.legendaryUses}.{sb.legendaryNote ? ` ${sb.legendaryNote}` : ""} Subito dopo il
                turno di un&apos;altra creatura il mostro può spendere un uso per una di queste azioni; recupera gli usi
                all&apos;inizio del suo turno.
              </p>
            ) : null}
            {sb[list].map((e) => (
              <Entry key={e.id} entry={e} onRoll={onRoll ? roll : undefined} />
            ))}
          </section>
        ) : null,
      )}
    </div>
  );
}

function Rule() {
  return <div className="my-2 h-0.5 bg-gradient-to-r from-accent/60 via-accent/30 to-transparent" />;
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="py-0.5">
      <span className="font-semibold text-accent-strong">{label}</span> {children}
    </p>
  );
}

export function RollChip({
  enabled,
  onClick,
  children,
  title,
  className,
}: {
  enabled: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  if (!enabled) return <span className={cn("font-semibold", className)}>{children}</span>;
  return (
    <button
      type="button"
      title={title ?? "Tira"}
      onClick={onClick}
      className={cn(
        "rounded bg-accent-soft px-1 font-semibold tabular-nums text-accent-strong transition-colors hover:bg-accent hover:text-on-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}

function Entry({ entry, onRoll }: { entry: StatblockEntry; onRoll?: StatblockRoll }) {
  const recharge = rechargeThreshold(entry.name);
  const blocks = splitBlocks(entry.desc);
  return (
    <div className="mb-1.5">
      {blocks.map((b, i) =>
        b.type === "list" ? (
          <ul key={i} className="my-1 list-disc space-y-0.5 pl-5">
            {b.items.map((item, j) => (
              <li key={j}>
                <RichLine text={item} label={entry.name} onRoll={onRoll} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className={i > 0 ? "mt-1" : undefined}>
            {i === 0 ? (
              <>
                <span className="font-semibold italic">{entry.name}</span>
                {recharge && onRoll ? (
                  <>
                    {" "}
                    <RollChip
                      enabled
                      title={`Ricarica: ${recharge}–6 su 1d6`}
                      onClick={() => onRoll({ type: "plain", label: `${entry.name}: ricarica`, formula: "1d6" })}
                    >
                      d6
                    </RollChip>
                  </>
                ) : null}
                {b.text ? ". " : null}
              </>
            ) : null}
            <RichLine text={b.text} label={entry.name} onRoll={onRoll} />
          </p>
        ),
      )}
      {blocks.length === 0 ? <p className="font-semibold italic">{entry.name}</p> : null}
    </div>
  );
}

type Block = { type: "p"; text: string } | { type: "list"; items: string[] };

/** Paragrafi separati da righe vuote; righe "- " = elenco puntato. */
function splitBlocks(desc: string): Block[] {
  const out: Block[] = [];
  for (const line of desc.replace(/\r\n/g, "\n").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const item = /^[-*•]\s+(.*)$/.exec(t);
    const last = out[out.length - 1];
    if (item) {
      if (last?.type === "list") last.items.push(item[1]);
      else out.push({ type: "list", items: [item[1]] });
    } else out.push({ type: "p", text: t });
  }
  // Il primo blocco deve essere un paragrafo (ci va il nome dell'azione).
  if (out[0]?.type === "list") out.unshift({ type: "p", text: "" });
  return out;
}

/** **grassetto**, _corsivo_ / *corsivo* e tiri cliccabili. */
function RichLine({ text, label, onRoll }: { text: string; label: string; onRoll?: StatblockRoll }) {
  const parts: ReactNode[] = [];
  let i = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|(?<![\w*])[_*](.+?)[_*](?![\w*])/g)) {
    if (m.index! > i) parts.push(<Rolls key={i} text={text.slice(i, m.index)} label={label} onRoll={onRoll} />);
    parts.push(
      m[1] !== undefined ? (
        <strong key={`b${m.index}`}>
          <Rolls text={m[1]} label={label} onRoll={onRoll} />
        </strong>
      ) : (
        <em key={`i${m.index}`}>
          <Rolls text={m[2]} label={label} onRoll={onRoll} />
        </em>
      ),
    );
    i = m.index! + m[0].length;
  }
  if (i < text.length) parts.push(<Rolls key={i} text={text.slice(i)} label={label} onRoll={onRoll} />);
  return <>{parts}</>;
}

function Rolls({ text, label, onRoll }: { text: string; label: string; onRoll?: StatblockRoll }) {
  return (
    <>
      {parseRollText(text).map((s, i) => {
        if (s.type === "text") return <Fragment key={i}>{s.text}</Fragment>;
        if (s.type === "dc") return <strong key={i}>{s.text}</strong>;
        if (s.type === "hit") {
          return (
            <RollChip
              key={i}
              enabled={!!onRoll}
              title="Tiro per colpire"
              onClick={() => onRoll?.({ type: "d20", label: `${label}: attacco`, modifier: s.bonus })}
            >
              {s.text}
            </RollChip>
          );
        }
        return (
          <RollChip
            key={i}
            enabled={!!onRoll}
            title={`Tira ${s.formula}`}
            onClick={() => onRoll?.({ type: "damage", label: `${label}: danni`, formula: s.formula })}
          >
            {s.text}
          </RollChip>
        );
      })}
    </>
  );
}
