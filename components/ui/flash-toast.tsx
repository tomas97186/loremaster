"use client";

import { useEffect } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { CheckCircle2 } from "lucide-react";

/**
 * Mostra un breve messaggio di conferma quando l'URL contiene ?flash=...
 * (impostato dalle Server Action che fanno redirect dopo un salvataggio).
 * Il messaggio resta finché il parametro è nell'URL; dopo qualche secondo
 * lo rimuoviamo con un replace, il che nasconde il toast. Va montata una
 * volta in un layout condiviso.
 */
export function FlashToast() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const flash = searchParams.get("flash");

  useEffect(() => {
    if (!flash) return;
    const timeout = setTimeout(() => {
      const params = new URLSearchParams(searchParams);
      params.delete("flash");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }, 3500);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flash]);

  if (!flash) return null;

  return (
    <div
      role="status"
      key={flash}
      className="fixed inset-x-4 bottom-4 z-50 flex animate-toast-in items-center gap-3 overflow-hidden rounded-2xl border border-border bg-surface/90 py-3 pl-3 pr-5 text-sm font-medium text-text shadow-pop backdrop-blur-md sm:inset-x-auto sm:right-6 sm:bottom-6"
    >
      <span className="inline-flex size-8 items-center justify-center rounded-xl bg-success/15 text-success">
        <CheckCircle2 size={18} />
      </span>
      {flash}
      <span
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-success/60"
        style={{ animation: "toast-progress 3.5s linear forwards" }}
      />
      <style>{`@keyframes toast-progress{from{transform:scaleX(1)}to{transform:scaleX(0)}}`}</style>
    </div>
  );
}
