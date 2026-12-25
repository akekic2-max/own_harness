"use client";

import { useMemo } from "react";
import { api, type Agent, type FachwissenEntry, type KnowledgeChange } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { formatGoalRelative } from "../goals/format";
import { BotIcon } from "./BotIcon";
import { ChangeDetails } from "./ChangeDetails";
import { ListRow, ListSection } from "./ListSection";
import { TopicText } from "./TopicText";
import { groupChanges, type ChangedItem } from "./groupChanges";
import { useLoaded } from "./useLoaded";

const ACTIONS: Record<KnowledgeChange["action"], { label: MessageKey; color: string }> = {
  created: { label: "knowledge.curator.action.created", color: "text-success" },
  updated: { label: "knowledge.curator.action.updated", color: "text-fg" },
  deleted: { label: "knowledge.curator.action.deleted", color: "text-danger" },
};

const loadTopics = () => api.fachwissen();
const loadChanges = () => api.knowledgeChanges(100);
const loadNothing = async (): Promise<KnowledgeChange[]> => [];

type Props = { agents: Agent[]; version: number; onChanged: () => void };

/**
 * Everything the bots learned, the latest first: one row per topic, even if it last changed long
 * ago, so that no saved knowledge is out of reach.
 */
export function ChangesSection({ version, ...props }: Props) {
  const { t } = useT();
  // Den Verlauf darf nur der Admin sehen. Alle anderen lesen hier die Themen.
  const { is_admin: isAdmin } = useMe();
  const topics = useLoaded<FachwissenEntry[]>(loadTopics, version);
  const changes = useLoaded(isAdmin ? loadChanges : loadNothing, version);
  const items = useMemo(
    () =>
      topics.data && (changes.data || changes.error)
        ? groupChanges(topics.data, changes.data ?? [])
        : null,
    [topics.data, changes.data, changes.error],
  );
  return (
    <ListSection
      title={t("knowledge.curator.changes")}
      hint={t("knowledge.learned.changesHint")}
      items={items}
      error={
        (topics.error && t("knowledge.fachwissen.loadError", { error: topics.error })) ||
        (changes.error && t("knowledge.curator.changesError", { error: changes.error }))
      }
      onRetry={() => {
        topics.retry();
        changes.retry();
      }}
      empty={t("knowledge.fachwissen.empty")}
      firstRows={8}
    >
      {(item) => <ItemRow key={item.path} item={item} {...props} />}
    </ListSection>
  );
}

/** Ein Thema oder die Regeln. Aufgeklappt steht oben, was jetzt gilt, darunter der Verlauf. */
function ItemRow({ item, agents, onChanged }: Omit<Props, "version"> & { item: ChangedItem }) {
  const { t, locale } = useT();
  const title = item.title ?? t("knowledge.rules.title");
  const latest = item.changes[0];
  const bots = item.agents.map((bot) => bot.name).join(", ");
  const parts = [latest && <ActionLabel key="action" change={latest} />, bots].filter(Boolean);
  return (
    <ListRow
      icon={<BotIcon agent={agents.find((agent) => item.agents.some((bot) => bot.id === agent.id))} />}
      title={title}
      line={
        <>
          {parts[0]}
          {parts[1] && " · "}
          {parts[1]}
        </>
      }
      meta={formatGoalRelative(item.date, locale)}
    >
      {() => (
        <div className="space-y-4">
          {item.topic && <TopicText topic={item.topic} />}
          {item.changes.length > 0 && (
            <ul className="divide-y divide-stroke border-t border-stroke">
              {item.changes.map((change) => (
                <ListRow
                  key={change.id}
                  title={change.reason}
                  line={<ActionLabel change={change} />}
                  meta={formatGoalRelative(change.created_at, locale)}
                  startOpen={!item.topic && item.changes.length === 1}
                >
                  {() => <ChangeDetails change={change} title={title} onChanged={onChanged} />}
                </ListRow>
              ))}
            </ul>
          )}
        </div>
      )}
    </ListRow>
  );
}

function ActionLabel({ change }: { change: KnowledgeChange }) {
  const { t } = useT();
  if (change.reverted_at) return <span>{t("knowledge.curator.reverted")}</span>;
  const { label, color } = ACTIONS[change.action];
  return <span className={`font-medium ${color}`}>{t(label)}</span>;
}
