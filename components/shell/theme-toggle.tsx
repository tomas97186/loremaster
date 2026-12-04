"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

type Theme = "system" | "light" | "dark";

const OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Chiaro", icon: Sun },
  { value: "system", label: "Sistema", icon: Monitor },
  { value: "dark", label: "Scuro", icon: Moon },
];

function readTheme(): Theme {
  try {
    const t = localStorage.getItem("lm-theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

/** Applica il tema a <html> e lo ricorda (lo script in app/layout.tsx lo rilegge al caricamento). */
function persistTheme(next: Theme) {
  const root = document.documentElement;
  if (next === "system") delete root.dataset.theme;
  else root.dataset.theme = next;
  try {
    if (next === "system") localStorage.removeItem("lm-theme");
    else localStorage.setItem("lm-theme", next);
  } catch {
    // localStorage non disponibile: il tema vale solo per questa pagina.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

const THEME_EVENT = "lm-theme-change";

function subscribe(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}

export function ThemeToggle({ compact }: { compact?: boolean }) {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "system" as Theme);
  const apply = persistTheme;

  if (compact) {
    const idx = OPTIONS.findIndex((o) => o.value === theme);
    const next = OPTIONS[(idx + 1) % OPTIONS.length];
    const Current = OPTIONS[idx]?.icon ?? Monitor;
    return (
      <button
        type="button"
        onClick={() => apply(next.value)}
        title={`Tema: ${OPTIONS[idx]?.label}. Passa a ${next.label.toLowerCase()}`}
        aria-label="Cambia tema"
        className="inline-flex size-9 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
      >
        <Current size={18} />
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Tema"
      className="flex rounded-xl border border-border bg-surface-2/60 p-0.5"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          title={label}
          onClick={() => apply(value)}
          className={cn(
            "inline-flex h-7 flex-1 items-center justify-center rounded-[10px] transition-all",
            theme === value
              ? "bg-surface text-text shadow-card ring-1 ring-border"
              : "text-text-muted hover:text-text",
          )}
        >
          <Icon size={14} />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
