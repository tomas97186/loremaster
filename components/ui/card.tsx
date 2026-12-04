import { cn } from "@/lib/utils";
import { Sparkles, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

export function Card({
  className,
  interactive,
  ...props
}: ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-surface p-5 shadow-card",
        interactive &&
          "transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lift",
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<"span"> & {
  tone?: "neutral" | "accent" | "gold" | "success" | "danger" | "info";
}) {
  const tones = {
    neutral: "bg-surface-2 text-text-muted ring-border",
    accent: "bg-accent-soft text-accent-strong ring-accent/20",
    gold: "bg-gold-soft text-gold ring-gold/20",
    success: "bg-success/12 text-success ring-success/20",
    danger: "bg-danger/12 text-danger ring-danger/20",
    info: "bg-info/12 text-info ring-info/20",
  };
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-inset",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

/** Quadratino con icona e sfondo tenue, per intestazioni e statistiche. */
export function IconTile({
  icon: Icon,
  className,
  size = "md",
}: {
  icon: LucideIcon;
  className?: string;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = {
    sm: "size-8 rounded-lg [&_svg]:size-4",
    md: "size-10 rounded-xl [&_svg]:size-5",
    lg: "size-12 rounded-2xl [&_svg]:size-6",
  };
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-accent-soft text-accent-strong ring-1 ring-inset ring-accent/15",
        sizes[size],
        className,
      )}
    >
      <Icon />
    </span>
  );
}

/** Scheda con intestazione (icona, titolo, azioni): il blocco base delle pagine di lavoro. */
export function Panel({
  icon,
  title,
  eyebrow,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={cn("rounded-2xl border border-border bg-surface shadow-card", className)}
    >
      <header className="flex items-center gap-3 border-b border-border/70 px-5 py-3.5">
        {icon ? <IconTile icon={icon} size="sm" /> : null}
        <div className="min-w-0 flex-1">
          {eyebrow ? <p className="eyebrow text-[10px]">{eyebrow}</p> : null}
          <h2 className="truncate font-display text-[17px] font-semibold text-text">{title}</h2>
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Sparkles,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-dashed border-border-strong bg-surface/60 px-6 py-12 text-center">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-48 w-72 rounded-full bg-accent/10 blur-3xl"
      />
      <div className="relative">
        <span className="mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-gradient-accent text-white shadow-lift">
          <Icon size={22} />
        </span>
        <h3 className="font-display text-lg font-semibold text-text">{title}</h3>
        {description ? (
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-text-muted">{description}</p>
        ) : null}
        {action ? <div className="mt-5 flex justify-center">{action}</div> : null}
      </div>
    </div>
  );
}
