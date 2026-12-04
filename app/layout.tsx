import type { Metadata, Viewport } from "next";
import { Cinzel, Fraunces, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

// Titoli: serif morbido e moderno (era già il font originale dell'app).
const display = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz", "SOFT"],
});

// Etichette incise in maiuscoletto, nello stile dei manuali fantasy.
const rune = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin"],
  weight: ["600", "700"],
});

const sans = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

const mono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Loremaster",
  description: "Campaign manager e assistente AI per il Dungeon Master.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4ede0" },
    { media: "(prefers-color-scheme: dark)", color: "#110d0a" },
  ],
};

/**
 * Applica tema e stato della sidebar salvati prima del primo paint,
 * per evitare il "flash" di tema sbagliato al caricamento.
 */
const bootScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("lm-theme");if(t==="light"||t==="dark")d.dataset.theme=t;if(localStorage.getItem("lm-sidebar")==="collapsed")d.dataset.sidebar="collapsed";}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="it"
      suppressHydrationWarning
      className={`${display.variable} ${rune.variable} ${sans.variable} ${mono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-bg text-text">{children}</body>
    </html>
  );
}
