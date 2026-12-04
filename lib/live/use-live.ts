"use client";

import { useEffect, useState } from "react";

export type LiveStatus = "connecting" | "open" | "error";

/** Si collega a un canale SSE e restituisce l'ultimo stato ricevuto. */
export function useLiveStream<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [revoked, setRevoked] = useState(false);

  useEffect(() => {
    if (!url) return;
    const es = new EventSource(url);
    es.addEventListener("state", (e) => {
      try {
        setData(JSON.parse((e as MessageEvent<string>).data) as T);
      } catch {
        // messaggio malformato: ignorato
      }
    });
    es.addEventListener("revoked", () => {
      setRevoked(true);
      es.close();
    });
    es.onopen = () => setStatus("open");
    // EventSource si ricollega da solo: segnaliamo solo lo stato.
    es.onerror = () => setStatus(es.readyState === EventSource.CLOSED ? "error" : "connecting");
    return () => es.close();
  }, [url]);

  return { data, status, revoked };
}
