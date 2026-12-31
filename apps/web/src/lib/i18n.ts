"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * English and Kiswahili. Each phrase is written next to its translation at the
 * place it is used: t("You pay", "Unalipa"). The choice is shared with the home
 * dashboard (public/tei-sw.js) through the "tei-lang" browser setting.
 */
export type Language = "en" | "sw";

const KEY = "tei-lang";
const listeners = new Set<() => void>();
let chosen: Language | null = null;

export function readLanguage(): Language {
  if (chosen) return chosen;
  try { return localStorage.getItem(KEY) === "sw" ? "sw" : "en"; } catch { return "en"; }
}

export function setLanguage(language: Language) {
  chosen = language;
  try { localStorage.setItem(KEY, language); } catch { /* kept for this visit only */ }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, readLanguage, () => "en");
}

export type Translate = (english: string, swahili: string) => string;

export function useText(): Translate {
  const language = useLanguage();
  return useCallback((english, swahili) => (language === "sw" ? swahili : english), [language]);
}
