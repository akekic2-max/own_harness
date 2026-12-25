"use client";

import { useCallback } from "react";
import { api, type Agent, type FachwissenEntry } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatGoalRelative } from "../goals/format";
import { Markdown } from "../Markdown";
import { BotIcon } from "./BotIcon";
import { ListRow, ListSection } from "./ListSection";
import { useLoaded } from "./useLoaded";

type BotKnowledge = { key: string; name: string; agent?: Agent; topics: FachwissenEntry[] };

/** What came from which bot: one row per bot, inside it the topics it contributed to. */
export function BotKnowledgeSection({
  agents,
  topics,
}: {
  agents: Agent[];
  topics: ReturnType<typeof useLoaded<FachwissenEntry[]>>;
}) {
  const { t, locale } = useT();
  return (
    <ListSection
      title={t("knowledge.learned.byBot")}
      hint={t("knowledge.fachwissen.description")}
      items={topics.data && groupByBot(topics.data, agents, t("knowledge.fachwissen.noBot"))}
      error={topics.error && t("knowledge.fachwissen.loadError", { error: topics.error })}
      onRetry={topics.retry}
      empty={t("knowledge.fachwissen.empty")}
      firstRows={10}
    >
      {(bot) => (
        <ListRow
          key={bot.key}
          icon={<BotIcon agent={bot.agent} />}
          title={bot.name}
          line={bot.topics.map((topic) => topic.title).join(", ")}
          meta={formatGoalRelative(bot.topics[0].updated_at, locale)}
        >
          {() => (
            <ul className="divide-y divide-stroke">
              {bot.topics.map((topic) => (
                <TopicRow key={topic.path} topic={topic} startOpen={bot.topics.length === 1} />
              ))}
            </ul>
          )}
        </ListRow>
      )}
    </ListSection>
  );
}

/** Ein Thema mit mehreren Bots steht bei jedem davon. Was keinem gehört, kommt ans Ende. */
function groupByBot(topics: FachwissenEntry[], agents: Agent[], noBot: string): BotKnowledge[] {
  const groups = new Map<string, BotKnowledge>();
  const rest: BotKnowledge = { key: "", name: noBot, topics: [] };
  for (const topic of topics) {
    if (topic.agents.length === 0) rest.topics.push(topic);
    for (const { id, name } of topic.agents) {
      const agent = agents.find((entry) => entry.id === id);
      // Von gelöschten Bots gibt es keinen Namen mehr, darum teilen sie sich eine Zeile.
      const key = agent ? id : name;
      const group = groups.get(key) ?? { key, name, agent, topics: [] };
      if (!group.topics.includes(topic)) group.topics.push(topic);
      groups.set(key, group);
    }
  }
  return [...groups.values(), ...(rest.topics.length > 0 ? [rest] : [])];
}

function TopicRow({ topic, startOpen }: { topic: FachwissenEntry; startOpen: boolean }) {
  const { t, locale } = useT();
  return (
    <ListRow
      title={topic.title}
      startOpen={startOpen}
      meta={[
        t(topic.facts === 1 ? "knowledge.fachwissen.facts.one" : "knowledge.fachwissen.facts.other", {
          count: topic.facts,
        }),
        formatGoalRelative(topic.updated_at, locale),
      ].join(" · ")}
    >
      {() => <Topic topic={topic} />}
    </ListRow>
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
