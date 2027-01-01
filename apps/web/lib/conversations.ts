import type { Agent, Group } from "./api";

/** Ein Eintrag der Liste links: ein Bot oder ein Gruppenchat. */
export type Conversation = { key: string; updatedAt: string | null } & (
  | { kind: "bot"; agent: Agent; waitingFor: string | null }
  | { kind: "group"; group: Group; members: Agent[] }
);

export const isWaiting = (item: Conversation) => item.kind === "bot" && item.waitingFor !== null;

/**
 * Mischt Bots und Gruppenchats in eine Liste. Was zuletzt benutzt wurde, steht oben. Bots, mit denen noch
 * niemand geschrieben hat, behalten am Ende ihre Reihenfolge.
 *
 * `waiting` sagt zu jedem wartenden Bot, worum es geht.
 */
export function listConversations(
  agents: Agent[],
  groups: Group[],
  waiting: ReadonlyMap<string, string>,
): Conversation[] {
  const bots: Conversation[] = agents.map((agent) => ({
    key: agent.id,
    kind: "bot",
    agent,
    updatedAt: agent.last_chat?.updated_at ?? null,
    waitingFor: waiting.get(agent.id) ?? null,
  }));
  const groupChats: Conversation[] = groups.map((group) => ({
    key: group.id,
    kind: "group",
    group,
    members: groupMembers(group, agents),
    updatedAt: group.updated_at,
  }));
  return [...groupChats, ...bots].sort((a, b) =>
    (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
  );
}

/** Die Bots einer Gruppe in der Reihenfolge, in der sie dazukamen. */
export const groupMembers = (group: Group, agents: Agent[]): Agent[] =>
  group.members.flatMap((id) => agents.find((agent) => agent.id === id) ?? []);

/** Eine Nachricht als eine Zeile ohne die Zeichen, mit denen Bots Text gestalten. */
export function oneLine(content: string): string {
  return content
    .replace(/```\w*|\*\*|`|^\s*(#+|[-*>])\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Die Aufgabe eines Bots. Bei eigenen Bots ist `label` nur ihr Name, dort sagt die Kurzbeschreibung mehr. */
export function agentTask({ custom, template }: Agent): string {
  return (custom && template.tagline) || template.label;
}
