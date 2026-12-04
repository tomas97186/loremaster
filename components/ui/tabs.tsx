"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Tabs({
  tabs,
}: {
  tabs: { id: string; label: string; content: ReactNode }[];
}) {
  const [active, setActive] = useState(tabs[0]?.id);

  return (
    <div>
      <div className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div
          role="tablist"
          className="inline-flex gap-1 rounded-xl border border-border bg-surface-2/70 p-1 text-sm"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active === tab.id}
              onClick={() => setActive(tab.id)}
              className={cn(
                "shrink-0 rounded-lg px-3.5 py-1.5 font-medium transition-all duration-200",
                active === tab.id
                  ? "bg-surface text-text shadow-card ring-1 ring-border"
                  : "text-text-muted hover:text-text",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          hidden={active !== tab.id}
          className={active === tab.id ? "animate-fade-in" : undefined}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
