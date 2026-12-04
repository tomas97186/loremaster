import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { IconTile } from "./card";

/** Intestazione standard delle pagine: icona, sopratitolo, titolo, descrizione e azioni. */
export function PageHeader({
  icon,
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  icon?: LucideIcon;
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-8 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="flex min-w-0 items-center gap-4">
        {icon ? <IconTile icon={icon} size="lg" /> : null}
        <div className="min-w-0">
          {eyebrow ? (
            <p className="eyebrow mb-0.5">
              {eyebrow}
            </p>
          ) : null}
          <h1 className="font-display text-2xl font-bold text-text sm:text-3xl">{title}</h1>
          {description ? (
            <p className="mt-0.5 text-sm text-text-muted">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
