"use client";

import { useCallback, useEffect, useState } from "react";

export type Preferences = {
  theme: "light" | "dark" | "system";
  fontSize: "small" | "normal" | "large";
  width: "normal" | "wide";
  sendKey: "enter" | "ctrl-enter";
  panelOpen: boolean;
  panelWidth: number;
  language: "de" | "en";
  /** Whether the tour was finished or skipped, so it starts by itself only once. */
  tourSeen: boolean;
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "system",
  fontSize: "normal",
  width: "normal",
  sendKey: "enter",
  panelOpen: true,
  panelWidth: 320,
  language: "de",
  tourSeen: false,
};

const KEY = "preferences";

/**
 * Fehlt etwas oder ist es beschädigt, gelten die Vorgaben. So klappt es auch nach neuen
 * Einstellungen.
 */
export function loadPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Preferences>;
    return { ...DEFAULT_PREFERENCES, ...saved };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** Apply the preferences to <html>: dark class, font size and chat width. */
export function applyPreferences(prefs: Preferences) {
  const root = document.documentElement;
  const dark =
    prefs.theme === "dark" ||
    (prefs.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.classList.toggle("dark", dark);
  root.dataset.font = prefs.fontSize;
  root.dataset.width = prefs.width;
  root.lang = prefs.language;
}

/** Display preferences kept in this browser, shared by all components through an event. */
export function usePreferences() {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);

  useEffect(() => {
    setPrefs(loadPreferences());
    const sync = () => setPrefs(loadPreferences());
    window.addEventListener("preferences", sync);
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => applyPreferences(loadPreferences());
    media.addEventListener("change", onSystem);
    return () => {
      window.removeEventListener("preferences", sync);
      media.removeEventListener("change", onSystem);
    };
  }, []);

  const update = useCallback((patch: Partial<Preferences>) => {
    const next = { ...loadPreferences(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
    applyPreferences(next);
    window.dispatchEvent(new Event("preferences"));
  }, []);

  return { prefs, update };
}
