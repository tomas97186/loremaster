import { BookOpen, ScrollText, Sparkles, Users } from "lucide-react";
import { D20 } from "@/components/ui/d20";

const FEATURES = [
  { icon: ScrollText, text: "Sessioni, quest e resoconti sempre a portata di mano" },
  { icon: Users, text: "NPC, luoghi e fazioni collegati tra loro" },
  { icon: Sparkles, text: "Un assistente AI che conosce il tuo mondo" },
  { icon: BookOpen, text: "Lore e note con menzioni @ tra le entità" },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Pannello decorativo */}
      <div className="relative hidden overflow-hidden bg-[#120c08] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="absolute -left-32 -top-32 size-[28rem] rounded-full bg-[#c2401f]/35 blur-[120px]" />
        <div aria-hidden className="absolute -bottom-40 right-0 size-[30rem] rounded-full bg-[#e2a43c]/25 blur-[120px]" />
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.07]"
          style={{
            // Reticolo esagonale, come una mappa da tavolo.
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='97' viewBox='0 0 56 97'%3E%3Cpath d='M28 0 56 16v32L28 64 0 48V16zM28 64v33' fill='none' stroke='white' stroke-width='1'/%3E%3C/svg%3E\")",
            backgroundSize: "56px 97px",
            maskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)",
          }}
        />

        <div className="relative flex items-center gap-2.5">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-gradient-accent ring-1 ring-inset ring-white/20">
            <D20 size={20} strokeWidth={1.9} />
          </span>
          <span className="font-rune text-xl font-bold tracking-[0.06em]">Loremaster</span>
        </div>

        <div className="relative max-w-md">
          <h2 className="font-display text-5xl font-bold leading-[1.05]">
            Il tuo tavolo,
            <br />
            <span className="bg-linear-to-r from-[#f08a5d] via-[#f2b66b] to-[#f5d78e] bg-clip-text text-transparent">
              ovunque tu sia.
            </span>
          </h2>
          <ul className="mt-10 space-y-4">
            {FEATURES.map(({ icon: Icon, text }, i) => (
              <li
                key={text}
                className="stagger flex animate-fade-up items-center gap-3 text-white/80"
                style={{ "--i": i + 2 } as React.CSSProperties}
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-inset ring-white/15 backdrop-blur">
                  <Icon size={17} />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-sm text-white/50">Campaign manager per Dungeon Master.</p>
      </div>

      {/* Form */}
      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="mb-8">
            <span className="mb-6 inline-flex size-11 items-center justify-center rounded-2xl bg-gradient-accent text-on-accent shadow-lift lg:hidden">
              <D20 size={22} strokeWidth={1.9} />
            </span>
            <h1 className="font-display text-3xl font-bold text-text">Bentornato</h1>
            <p className="mt-1 text-text-muted">Accedi per riprendere le tue campagne.</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
