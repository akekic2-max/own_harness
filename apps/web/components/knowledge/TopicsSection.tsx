"use client";

import { useCallback } from "react";
import { api, type FachwissenEntry } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatGoalRelative } from "../goals/format";
import { Markdown } from "../Markdown";
import { LearnedRow, LearnedSection } from "./LearnedList";
import { useLoaded } from "./useLoaded";

/** Everything the bots know about the company, one row per topic, the latest first. */
export function TopicsSection({ topics }: { topics: ReturnType<typeof useLoaded<FachwissenEntry[]>> }) {
  const { t, locale } = useT();
  return (
    <LearnedSection
      title={t("knowledge.learned.facts")}
      hint={t("knowledge.fachwissen.description")}
      items={topics.data}
      error={topics.error && t("knowledge.fachwissen.loadError", { error: topics.error })}
      onRetry={topics.retry}
      empty={t("knowledge.fachwissen.empty")}
    >
      {(topic) => (
        <LearnedRow
          key={topic.path}
          title={topic.title}
          meta={[
            t(topic.facts === 1 ? "knowledge.fachwissen.facts.one" : "knowledge.fachwissen.facts.other", {
              count: topic.facts,
            }),
            formatGoalRelative(topic.updated_at, locale),
          ].join(" · ")}
        >
          {() => <Topic topic={topic} />}
        </LearnedRow>
      )}
    </LearnedSection>
  );
}

/** Der Text eines Themas. Er wird erst beim Öffnen geladen. */
function Topic({ topic }: { topic: FachwissenEntry }) {
  const { t } = useT();
  const { path, updated_at } = topic;
  const load = useCallback(
    () => api.fachwissenFile(path.replace(/^.*\//, "").replace(/\.md$/, "")),
    [path],
  );
  const { data, error } = useLoaded(load, updated_at);
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>;

  // Der Titel steht schon in der Zeile darüber.
  const text = data.content.replace(/^\s*# .*\n?/, "").trim();
  if (!text) return <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.emptyPage")}</p>;
  const facts = parseFacts(text);
  if (!facts) return <Markdown text={text} />;
  return (
    <ul className="max-w-[46rem] space-y-3">
      {facts.map((fact, index) => (
        <li key={index} className="border-l-2 border-stroke pl-4">
          <Markdown text={fact.text} />
          {fact.source && <p className="text-xs wrap-anywhere text-fg-subtle">{fact.source}</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Splits lines like "- Fact (Quelle: chat, date)" so that the source does not get in the way while
 * reading. Any other text gives null and is shown as it is.
 */
function parseFacts(text: string): { text: string; source: string | null }[] | null {
  const lines = text.split("\n").filter((line) => line.trim());
  if (!lines.every((line) => line.startsWith("- "))) return null;
  return lines.map((line) => {
    const match = /^- (.+?)\s*\((Quelle: .+)\)\.?\s*$/.exec(line);
    return match ? { text: match[1], source: match[2] } : { text: line.slice(2), source: null };
  });
}
