"use client";

import { useT } from "@/lib/i18n";
import { Markdown } from "../Markdown";
import { formatDate } from "./shared";

/** Ein gespeicherter Satz, etwa eine Regel. Die Quelle steht klein darunter statt mitten im Text. */
export function Entry({ text }: { text: string }) {
  const { body, source } = splitSource(text);
  return (
    <div className="prose-quiet-code max-w-[46rem] wrap-anywhere">
      <Markdown text={body} />
      {source && <SourceLine source={source} />}
    </div>
  );
}

/** Where something comes from. Dates like 2026-12-18 are shown the way the language writes them. */
export function SourceLine({ source }: { source: string }) {
  const { t, locale } = useT();
  const readable = source.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (date) => formatDate(date, locale));
  return (
    <p className="mt-1 text-xs wrap-anywhere text-fg-subtle">
      {t("knowledge.shared.source", { source: readable })}
    </p>
  );
}

/** Nur für die Anzeige: Der gespeicherte Text behält seine Quelle. */
function splitSource(text: string): { body: string; source: string | null } {
  const match = /^(.+?)\s*\(Quelle: (.+)\)\.?\s*$/.exec(text);
  return match ? { body: match[1], source: match[2] } : { body: text, source: null };
}
