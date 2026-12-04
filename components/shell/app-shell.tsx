"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronsUpDown,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CAMPAIGN_SECTIONS,
  campaignGradient,
  campaignIdFromPath,
  initials,
  sectionHref,
} from "@/lib/navigation";
import { signOut } from "@/app/(auth)/actions";
import { D20 } from "@/components/ui/d20";
import { CommandPalette } from "./command-palette";
import { ThemeToggle } from "./theme-toggle";

export interface ShellCampaign {
  id: string;
  name: string;
  system: string | null;
  theme_color: string | null;
}

export function AppShell({
  campaigns,
  userEmail,
  children,
}: {
  campaigns: ShellCampaign[];
  userEmail: string | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const campaignId = campaignIdFromPath(pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openSearch = useCallback(() => {
    setDrawerOpen(false);
    setPaletteOpen(true);
  }, []);

  const sidebarProps = {
    pathname,
    campaignId,
    campaigns,
    userEmail,
    onSearch: openSearch,
  };

  return (
    <div className="flex min-h-screen w-full">
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-screen w-[264px] shrink-0 border-r border-border bg-surface/70 backdrop-blur-xl transition-[width] duration-300 ease-out lg:flex lg:flex-col sidebar-collapsed:w-[76px]">
        <SidebarContent {...sidebarProps} collapsible />
      </aside>

      {/* Drawer mobile */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 animate-fade-in bg-black/40 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-hidden
          />
          <aside className="relative flex h-full w-[284px] max-w-[85vw] animate-slide-in-left flex-col border-r border-border bg-surface shadow-pop">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Chiudi menu"
              className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text"
            >
              <X size={18} />
            </button>
            <SidebarContent {...sidebarProps} onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superiore mobile */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-surface/80 px-3 backdrop-blur-xl lg:hidden">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Apri menu"
            className="inline-flex size-9 items-center justify-center rounded-xl text-text-muted hover:bg-surface-2 hover:text-text"
          >
            <Menu size={20} />
          </button>
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2">
            <Logo />
            <span className="truncate font-display text-base font-bold">
              {campaigns.find((c) => c.id === campaignId)?.name ?? "Loremaster"}
            </span>
          </Link>
          <button
            type="button"
            onClick={openSearch}
            aria-label="Cerca"
            className="ml-auto inline-flex size-9 items-center justify-center rounded-xl text-text-muted hover:bg-surface-2 hover:text-text"
          >
            <Search size={19} />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        campaigns={campaigns}
        campaignId={campaignId}
      />
    </div>
  );
}

function Logo() {
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-accent text-on-accent shadow-[0_6px_16px_-6px_var(--color-accent)] ring-1 ring-inset ring-white/20">
      <D20 size={18} strokeWidth={1.9} />
    </span>
  );
}

function SidebarContent({
  pathname,
  campaignId,
  campaigns,
  userEmail,
  onSearch,
  onNavigate,
  collapsible,
}: {
  pathname: string;
  campaignId: string | null;
  campaigns: ShellCampaign[];
  userEmail: string | null;
  onSearch: () => void;
  onNavigate?: () => void;
  /** Solo la sidebar desktop può essere compressa a sole icone. */
  collapsible?: boolean;
}) {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- rilevato solo lato client
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  // Nella sidebar desktop, in modalità compressa, nascondiamo le etichette.
  const hideWhenCollapsed = collapsible ? "sidebar-collapsed:hidden" : "";
  const current = campaigns.find((c) => c.id === campaignId);

  const toggleCollapsed = () => {
    const root = document.documentElement;
    const collapsed = root.dataset.sidebar === "collapsed";
    if (collapsed) delete root.dataset.sidebar;
    else root.dataset.sidebar = "collapsed";
    try {
      localStorage.setItem("lm-sidebar", collapsed ? "expanded" : "collapsed");
    } catch {}
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Intestazione */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center gap-2.5 px-4",
          collapsible && "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
        )}
      >
        <Link href="/dashboard" onClick={onNavigate} className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <span className={cn("font-rune text-[17px] font-bold tracking-[0.06em]", hideWhenCollapsed)}>
            Loremaster
          </span>
        </Link>
        {collapsible ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label="Comprimi barra laterale"
            title="Comprimi barra laterale"
            className="ml-auto inline-flex size-8 items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-surface-2 hover:text-text sidebar-collapsed:hidden"
          >
            <PanelLeftClose size={17} />
          </button>
        ) : null}
      </div>

      {/* Ricerca */}
      <div className={cn("px-3 pb-2", collapsible && "sidebar-collapsed:px-0 sidebar-collapsed:flex sidebar-collapsed:justify-center")}>
        <button
          type="button"
          onClick={onSearch}
          title="Cerca"
          className={cn(
            "group flex h-10 w-full items-center gap-2.5 rounded-xl border border-border bg-surface px-3 text-sm text-text-muted shadow-card transition-all hover:border-accent/40 hover:text-text",
            collapsible && "sidebar-collapsed:size-10 sidebar-collapsed:justify-center sidebar-collapsed:px-0",
          )}
        >
          <Search size={16} className="shrink-0" />
          <span className={cn("flex-1 text-left", hideWhenCollapsed)}>Cerca…</span>
          <kbd
            className={cn(
              "rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-medium",
              hideWhenCollapsed,
            )}
          >
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
      </div>

      {campaignId && current ? (
        <div className={cn("px-3 pb-1 pt-2", collapsible && "sidebar-collapsed:px-2")}>
          <CampaignSwitcher
            current={current}
            campaigns={campaigns}
            collapsible={collapsible}
            onNavigate={onNavigate}
          />
        </div>
      ) : null}

      <nav className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4">
        <NavGroup label="Generale" hideLabel={hideWhenCollapsed}>
          <NavItem
            href="/dashboard"
            icon={LayoutDashboard}
            label="Dashboard"
            active={pathname === "/dashboard"}
            collapsible={collapsible}
            onNavigate={onNavigate}
          />
          <NavItem
            href="/settings"
            icon={Settings}
            label="Impostazioni"
            active={pathname.startsWith("/settings")}
            collapsible={collapsible}
            onNavigate={onNavigate}
          />
        </NavGroup>

        {campaignId ? (
          <>
            <NavGroup label="Campagna" hideLabel={hideWhenCollapsed}>
              {CAMPAIGN_SECTIONS.map((section) => {
                const href = sectionHref(campaignId, section);
                const active = section.segment
                  ? pathname.startsWith(href)
                  : pathname === href;
                return (
                  <NavItem
                    key={section.key}
                    href={href}
                    icon={section.icon}
                    label={section.label}
                    active={active}
                    soon={section.soon}
                    collapsible={collapsible}
                    onNavigate={onNavigate}
                  />
                );
              })}
            </NavGroup>
          </>
        ) : campaigns.length > 0 ? (
          <NavGroup label="Campagne" hideLabel={hideWhenCollapsed}>
            {campaigns.slice(0, 8).map((c) => (
              <Link
                key={c.id}
                href={`/campaigns/${c.id}`}
                onClick={onNavigate}
                title={c.name}
                className={cn(
                  "flex h-9 items-center gap-2.5 rounded-xl px-2 text-sm text-text-muted transition-colors hover:bg-surface-2 hover:text-text",
                  collapsible && "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
                )}
              >
                <CampaignAvatar campaign={c} size="sm" />
                <span className={cn("truncate", hideWhenCollapsed)}>{c.name}</span>
              </Link>
            ))}
            <NavItem
              href="/campaigns/new"
              icon={Plus}
              label="Nuova campagna"
              active={pathname === "/campaigns/new"}
              collapsible={collapsible}
              onNavigate={onNavigate}
            />
          </NavGroup>
        ) : null}
      </nav>

      {/* Piè di pagina */}
      <div
        className={cn(
          "shrink-0 space-y-2 border-t border-border p-3",
          collapsible && "sidebar-collapsed:flex sidebar-collapsed:flex-col sidebar-collapsed:items-center sidebar-collapsed:space-y-1",
        )}
      >
        {collapsible ? (
          <>
            <div className="sidebar-collapsed:hidden">
              <ThemeToggle />
            </div>
            <div className="hidden sidebar-collapsed:block">
              <ThemeToggle compact />
            </div>
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Espandi barra laterale"
              title="Espandi barra laterale"
              className="hidden size-9 items-center justify-center rounded-xl text-text-muted hover:bg-surface-2 hover:text-text sidebar-collapsed:inline-flex"
            >
              <PanelLeftOpen size={18} />
            </button>
          </>
        ) : (
          <ThemeToggle />
        )}
        <form action={signOut}>
          <button
            type="submit"
            title="Esci"
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-xl px-2 text-sm text-text-muted transition-colors hover:bg-danger/10 hover:text-danger",
              collapsible && "sidebar-collapsed:size-9 sidebar-collapsed:justify-center sidebar-collapsed:px-0",
            )}
          >
            <LogOut size={17} className="shrink-0" />
            <span className={cn("min-w-0 flex-1 truncate text-left", hideWhenCollapsed)}>
              Esci
              {userEmail ? (
                <span className="block truncate text-[11px] text-text-muted/80">{userEmail}</span>
              ) : null}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}

function NavGroup({
  label,
  hideLabel,
  children,
}: {
  label: string;
  hideLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="mt-4 first:mt-2">
      <p
        className={cn(
          "mb-1 px-2 font-rune text-[10.5px] font-bold uppercase tracking-[0.16em] text-gold/80",
          hideLabel,
        )}
      >
        {label}
      </p>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function NavItem({
  href,
  icon: Icon,
  label,
  active,
  soon,
  collapsible,
  onNavigate,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  active: boolean;
  soon?: boolean;
  collapsible?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-xl px-2.5 text-sm font-medium transition-all duration-150",
        active
          ? "bg-accent-soft text-accent-strong"
          : "text-text-muted hover:bg-surface-2 hover:text-text",
        soon && "opacity-60",
        collapsible && "sidebar-collapsed:mx-auto sidebar-collapsed:size-10 sidebar-collapsed:justify-center sidebar-collapsed:px-0",
      )}
    >
      {active ? (
        <span
          aria-hidden
          className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-accent"
        />
      ) : null}
      <Icon
        size={17}
        className={cn(
          "shrink-0 transition-transform duration-200 group-hover:scale-110",
          active && "text-accent",
        )}
      />
      <span className={cn("truncate", collapsible && "sidebar-collapsed:hidden")}>{label}</span>
      {soon ? (
        <span
          className={cn(
            "ml-auto rounded-full bg-gold-soft px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-gold",
            collapsible && "sidebar-collapsed:hidden",
          )}
        >
          presto
        </span>
      ) : null}
    </Link>
  );
}

export function CampaignAvatar({
  campaign,
  size = "md",
}: {
  campaign: Pick<ShellCampaign, "id" | "name" | "theme_color">;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-rune font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]",
        size === "sm" ? "size-6 rounded-md text-[10px]" : "size-9 rounded-xl text-xs",
      )}
      style={{ background: campaignGradient(campaign.id, campaign.theme_color) }}
    >
      {initials(campaign.name)}
    </span>
  );
}

function CampaignSwitcher({
  current,
  campaigns,
  collapsible,
  onNavigate,
}: {
  current: ShellCampaign | undefined;
  campaigns: ShellCampaign[];
  collapsible?: boolean;
  onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!current) return null;

  const close = () => {
    setOpen(false);
    onNavigate?.();
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={current.name}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface p-2 text-left shadow-card transition-all hover:border-border-strong",
          collapsible && "sidebar-collapsed:justify-center sidebar-collapsed:border-transparent sidebar-collapsed:bg-transparent sidebar-collapsed:shadow-none",
        )}
      >
        <CampaignAvatar campaign={current} />
        <span className={cn("min-w-0 flex-1", collapsible && "sidebar-collapsed:hidden")}>
          <span className="block truncate text-sm font-semibold text-text">{current.name}</span>
          <span className="block truncate text-[11px] text-text-muted">
            {current.system ?? "Campagna"}
          </span>
        </span>
        <ChevronsUpDown
          size={15}
          className={cn("shrink-0 text-text-muted", collapsible && "sidebar-collapsed:hidden")}
        />
      </button>

      {open ? (
        <div
          className={cn(
            "absolute left-0 right-0 top-full z-40 mt-1.5 animate-scale-in rounded-2xl border border-border bg-surface p-1.5 shadow-pop",
            collapsible && "sidebar-collapsed:left-full sidebar-collapsed:right-auto sidebar-collapsed:top-0 sidebar-collapsed:ml-2 sidebar-collapsed:mt-0 sidebar-collapsed:w-64",
          )}
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
            Cambia campagna
          </p>
          <div className="max-h-72 overflow-y-auto">
            {campaigns.map((c) => (
              <Link
                key={c.id}
                href={`/campaigns/${c.id}`}
                onClick={close}
                className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-text transition-colors hover:bg-surface-2"
              >
                <CampaignAvatar campaign={c} size="sm" />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {c.id === current.id ? <Check size={15} className="text-accent" /> : null}
              </Link>
            ))}
          </div>
          <div className="mt-1 border-t border-border pt-1">
            <Link
              href="/dashboard"
              onClick={close}
              className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            >
              <LayoutGrid size={15} />
              Tutte le campagne
            </Link>
            <Link
              href="/campaigns/new"
              onClick={close}
              className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            >
              <Plus size={15} />
              Nuova campagna
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
