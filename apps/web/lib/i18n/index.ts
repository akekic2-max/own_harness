"use client";

import { useCallback } from "react";
import { usePreferences } from "@/lib/preferences";
import { agent } from "./agent";
import { chat } from "./chat";
import { common } from "./common";
import { goals } from "./goals";
import { knowledge } from "./knowledge";
import { onboarding } from "./onboarding";
import { pcs } from "./pcs";
import { tour } from "./tour";

export type Language = "de" | "en";

/**
 * UI texts per area. Every area file exports `{ de: {...}, en: {...} }` with the same keys;
 * German is the source language. Keys are namespaced by area, e.g. `agent.goals.add`.
 */
const AREAS = { common, chat, agent, knowledge, goals, onboarding, pcs, tour } as const;

type Area = keyof typeof AREAS;
type AreaKeys<A extends Area> = keyof (typeof AREAS)[A]["de"] & string;
export type MessageKey = { [A in Area]: `${A}.${AreaKeys<A>}` }[Area];
export type Vars = Record<string, string | number>;

/** Return the text for a key in a language, with `{name}` placeholders filled in. */
export function translate(language: Language, key: MessageKey, vars?: Vars): string {
  const dot = key.indexOf(".");
  const area = AREAS[key.slice(0, dot) as Area] as {
    de: Record<string, string>;
    en: Record<string, string>;
  };
  const name = key.slice(dot + 1);
  const text = area[language][name] ?? area.de[name] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, field: string) =>
    field in vars ? String(vars[field]) : match,
  );
}

/** Locale for Intl date and number formatting in the current UI language. */
export function localeOf(language: Language): string {
  return language === "en" ? "en-GB" : "de-DE";
}

/** Translation hook: `const { t, language, locale } = useT();` */
export function useT() {
  const { prefs } = usePreferences();
  const language: Language = prefs.language === "en" ? "en" : "de";
  const t = useCallback(
    (key: MessageKey, vars?: Vars) => translate(language, key, vars),
    [language],
  );
  return { t, language, locale: localeOf(language) };
}
