"use client";

import { useSyncExternalStore } from "react";

// Pannello assistente aperto/chiuso: condiviso tra il pulsante nell'intestazione
// e lo spazio di lavoro, ricordato nel browser tra una sessione e l'altra.
const KEY = "lm-session-assistant";
const EVENT = "lm-session-assistant-change";

function read() {
  try {
    return localStorage.getItem(KEY) !== "closed";
  } catch {
    return true;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

export function setAssistantOpen(open: boolean) {
  try {
    localStorage.setItem(KEY, open ? "open" : "closed");
  } catch {
    // Senza localStorage la scelta vale solo fino al prossimo evento.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useAssistantOpen() {
  return useSyncExternalStore(subscribe, read, () => true);
}
