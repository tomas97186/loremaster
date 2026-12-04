import type { Viewport } from "next";

// Sul telefono la mappa gestisce da sé pizzico e trascinamento: niente zoom della pagina.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#060504",
};

export const metadata = { title: "Al tavolo · Loremaster" };

export default function PlayLayout({ children }: { children: React.ReactNode }) {
  return children;
}
