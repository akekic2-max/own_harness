import type { FachwissenEntry, KnowledgeChange, OriginBot } from "@/lib/api";

/** A topic with its history. Deleted topics and the rules only have a history. */
export type ChangedItem = {
  path: string;
  /** null for the company rules, whose name depends on the language. */
  title: string | null;
  topic?: FachwissenEntry;
  /** The latest first. */
  changes: KnowledgeChange[];
  agents: OriginBot[];
  date: string;
};

const RULES = "organization_memory.md";

/** Puts every change to its topic and sorts by the latest change. */
export function groupChanges(topics: FachwissenEntry[], changes: KnowledgeChange[]): ChangedItem[] {
  const history = new Map<string, KnowledgeChange[]>(topics.map((topic) => [topic.path, []]));
  for (const change of changes) {
    history.set(change.path, [...(history.get(change.path) ?? []), change]);
  }
  return [...history]
    .map(([path, own]) => {
      const topic = topics.find((entry) => entry.path === path);
      return {
        path,
        title: path === RULES ? null : (topic?.title ?? oldTitle(own[0])),
        topic,
        changes: own,
        agents: topic?.agents ?? own[0].agents,
        date: topic?.updated_at ?? own[0].created_at,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Ein gelöschtes Thema heißt wie in seiner letzten Fassung. Dateinamen sagen wenig. */
function oldTitle({ path, before, after }: KnowledgeChange): string {
  return /^# (.+)$/m.exec(after ?? before ?? "")?.[1] ?? path;
}
