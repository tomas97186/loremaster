import {
  BookOpen,
  CalendarDays,
  Compass,
  Gem,
  Image as ImageIcon,
  Map as MapIcon,
  MapPin,
  ScrollText,
  Skull,
  Shield,
  Sparkles,
  Swords,
  Users,
  Wand2,
  type LucideIcon,
} from "lucide-react";

export type CampaignSectionKey =
  | "overview"
  | "sessions"
  | "locations"
  | "maps"
  | "npcs"
  | "bestiary"
  | "spells"
  | "characters"
  | "factions"
  | "quests"
  | "items"
  | "lore"
  | "assistant"
  | "images";

export interface CampaignSection {
  key: CampaignSectionKey;
  /** Segmento URL dopo /campaigns/[id] ("" per la panoramica). */
  segment: string;
  label: string;
  icon: LucideIcon;
  /** Breve descrizione mostrata nelle intestazioni di pagina. */
  description?: string;
  /** Etichetta per l'azione "crea nuovo", se la sezione la supporta. */
  newLabel?: string;
  soon?: boolean;
}

export const CAMPAIGN_SECTIONS: CampaignSection[] = [
  { key: "overview", segment: "", label: "Panoramica", icon: Compass },
  {
    key: "sessions",
    segment: "sessions",
    label: "Sessioni",
    icon: CalendarDays,
    description: "Preparazione, gioco dal vivo e resoconti.",
    newLabel: "Nuova sessione",
  },
  {
    key: "locations",
    segment: "locations",
    label: "Luoghi",
    icon: MapPin,
    description: "Regioni, città e dungeon del tuo mondo.",
    newLabel: "Nuovo luogo",
  },
  {
    key: "maps",
    segment: "maps",
    label: "Mappe",
    icon: MapIcon,
    description: "Mappe tattiche con griglia, muri, token e visibilità.",
    newLabel: "Nuova mappa",
  },
  {
    key: "npcs",
    segment: "npcs",
    label: "NPC",
    icon: Users,
    description: "Le persone che i giocatori incontreranno.",
    newLabel: "Nuovo NPC",
  },
  {
    key: "bestiary",
    segment: "bestiary",
    label: "Bestiario",
    icon: Skull,
    description: "Mostri e blocchi statistiche (SRD 5.2 e homebrew).",
    newLabel: "Nuovo mostro",
  },
  {
    key: "spells",
    segment: "spells",
    label: "Incantesimi",
    icon: Wand2,
    description: "Compendio SRD 5.2 e incantesimi homebrew della campagna.",
  },
  {
    key: "characters",
    segment: "characters",
    label: "Personaggi",
    icon: Swords,
    description: "Il gruppo di avventurieri al tavolo.",
    newLabel: "Nuovo personaggio",
  },
  {
    key: "factions",
    segment: "factions",
    label: "Fazioni",
    icon: Shield,
    description: "Gilde, casate, culti e alleanze.",
    newLabel: "Nuova fazione",
  },
  {
    key: "quests",
    segment: "quests",
    label: "Quest",
    icon: ScrollText,
    description: "Missioni, trame e obiettivi in corso.",
    newLabel: "Nuova quest",
  },
  {
    key: "items",
    segment: "items",
    label: "Oggetti",
    icon: Gem,
    description: "Tesori, artefatti e oggetti magici.",
    newLabel: "Nuovo oggetto",
  },
  {
    key: "lore",
    segment: "lore",
    label: "Lore / Note",
    icon: BookOpen,
    description: "Storia del mondo, regole homebrew, appunti.",
    newLabel: "Nuova nota",
  },
  { key: "assistant", segment: "assistant", label: "Assistente", icon: Sparkles },
  { key: "images", segment: "images", label: "Immagini", icon: ImageIcon, soon: true },
];

export function sectionBySegment(segment: string | undefined) {
  return CAMPAIGN_SECTIONS.find((s) => s.segment === (segment ?? ""));
}

export function sectionHref(campaignId: string, section: CampaignSection) {
  return section.segment
    ? `/campaigns/${campaignId}/${section.segment}`
    : `/campaigns/${campaignId}`;
}

/** Estrae l'id campagna dal percorso corrente (null fuori da una campagna). */
export function campaignIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/campaigns\/([^/]+)/);
  if (!match || match[1] === "new") return null;
  return match[1];
}

/** Tonalità deterministica (0-359) a partire da una stringa, per copertine e avatar. */
export function hueFromString(value: string) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Sfondo per la copertina di una campagna: usa `theme_color` se è un colore
 * valido, altrimenti un gradiente generato dall'id (stabile nel tempo).
 * Toni profondi e un po' desaturati, come la copertina in pelle di un tomo.
 */
export function campaignGradient(id: string, themeColor?: string | null) {
  if (themeColor && HEX_COLOR.test(themeColor.trim())) {
    const c = themeColor.trim();
    return `radial-gradient(120% 90% at 85% 0%, color-mix(in oklab, ${c} 80%, #f5c46a) 0%, transparent 55%), linear-gradient(140deg, ${c} 0%, color-mix(in oklab, ${c} 45%, #120a06) 100%)`;
  }
  const h = hueFromString(id);
  return `radial-gradient(120% 90% at 85% 0%, oklch(0.62 0.13 ${(h + 30) % 360}) 0%, transparent 55%), linear-gradient(140deg, oklch(0.48 0.12 ${h}) 0%, oklch(0.24 0.06 ${(h + 20) % 360}) 100%)`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
