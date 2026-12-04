import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Plus } from "lucide-react";
import { Card, EmptyState } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { sectionBySegment } from "@/lib/navigation";

export function EntityListPage<T extends { id: string }>({
  title,
  newHref,
  newLabel = "Nuovo",
  items,
  basePath,
  emptyTitle,
  emptyDescription,
  renderCard,
  filters,
}: {
  title: string;
  newHref: string;
  newLabel?: string;
  items: T[];
  basePath: (item: T) => string;
  emptyTitle: string;
  emptyDescription?: string;
  renderCard: (item: T) => ReactNode;
  filters?: ReactNode;
}) {
  // La sezione (icona e descrizione) si ricava dal link "nuovo": /campaigns/:id/<sezione>/new
  const section = sectionBySegment(newHref.split("/").at(-2));

  return (
    <div>
      <PageHeader
        icon={section?.icon}
        eyebrow={`${items.length} ${items.length === 1 ? "elemento" : "elementi"}`}
        title={title}
        description={section?.description}
        actions={
          <ButtonLink href={newHref}>
            <Plus />
            {newLabel}
          </ButtonLink>
        }
      />
      {filters ? <div className="mb-5">{filters}</div> : null}
      {items.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {items.map((item, i) => (
            <Link
              key={item.id}
              href={basePath(item)}
              className="group stagger block animate-fade-up rounded-2xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/25"
              style={{ "--i": i } as CSSProperties}
            >
              <Card
                interactive
                className="relative h-full overflow-hidden before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:origin-left before:scale-x-0 before:bg-gradient-accent before:transition-transform before:duration-300 group-hover:before:scale-x-100"
              >
                {renderCard(item)}
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={section?.icon}
          title={emptyTitle}
          description={emptyDescription}
          action={
            <ButtonLink href={newHref}>
              <Plus />
              {newLabel}
            </ButtonLink>
          }
        />
      )}
    </div>
  );
}
