"use client";

import { useContext, useEffect, useRef, type ReactNode } from "react";
import type { Agent, Group } from "@/lib/api";
import { isWaiting, oneLine, type Conversation } from "@/lib/conversations";
import { formatShort } from "@/lib/dates";
import { useT, type MessageKey, type Vars } from "@/lib/i18n";
import { WorkingAgents } from "@/lib/useActivity";
import { Avatar, AvatarPair } from "./Avatar";
import { ActionRow, RenamableRow, roomForActions } from "./EditableRow";

type Props = {
  items: Conversation[];
  agents: Agent[];
  /** Der Bot oder Gruppenchat, der gerade offen ist. */
  currentKey: string | null;
  /** Der gewählte Bot soll immer zu sehen sein, auch nach dem Öffnen des Menüs auf dem Handy. */
  revealKey: string;
  onSelectAgent: (id: string) => void;
  onEditAgent: (id: string) => void;
  onDeleteAgent: (agent: Agent) => void;
  onSelectGroup: (id: string) => void;
  onRenameGroup: (id: string, title: string) => void;
  onDeleteGroup: (id: string) => void;
};

type Translate = (key: MessageKey, vars?: Vars) => string;

/** Alle Bots und Gruppenchats. Zuerst kommt, was auf die Person wartet. */
export function ConversationList(props: Props) {
  const { t } = useT();
  const root = useRef<HTMLDivElement>(null);
  const waiting = props.items.filter(isWaiting);
  const others = props.items.filter((item) => !isWaiting(item));

  useEffect(() => {
    root.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [props.revealKey]);

  const rows = (items: Conversation[]) => (
    <ul className="space-y-0.5">
      {items.map((item) =>
        item.kind === "bot" ? (
          <BotRow key={item.key} {...props} item={item} />
        ) : (
          <GroupRow key={item.key} {...props} item={item} />
        ),
      )}
    </ul>
  );
  return (
    <div ref={root} className="space-y-5">
      {waiting.length > 0 && (
        <section>
          <h2 className={sectionHeading}>{t("common.sidebar.waitingChats")}</h2>
          {rows(waiting)}
        </section>
      )}
      {others.length > 0 && (
        <section>
          {waiting.length > 0 && <h2 className={sectionHeading}>{t("common.sidebar.otherChats")}</h2>}
          {rows(others)}
        </section>
      )}
    </div>
  );
}

export const sectionHeading = "px-3 pb-1.5 text-sm font-medium text-fg-muted";

/** Ein Bot. Die zweite Zeile sagt, was er gerade tut, worauf er wartet oder was er zuletzt schrieb. */
function BotRow({ item, ...props }: Props & { item: Conversation & { kind: "bot" } }) {
  const { t } = useT();
  const { agent, waitingFor } = item;
  const working = useContext(WorkingAgents).has(agent.id);
  const lastText = oneLine(agent.last_chat?.content ?? "");
  return (
    <ActionRow
      editLabel={t("common.agent.editAria", { name: agent.name })}
      deleteLabel={t("common.agent.deleteAria", { name: agent.name })}
      onEdit={() => props.onEditAgent(agent.id)}
      // Einen freigeschalteten Bot löscht nur sein Besitzer.
      onDelete={agent.owned ? () => props.onDeleteAgent(agent) : undefined}
    >
      <Row
        figure={<Avatar agent={agent} size="list" />}
        name={agent.name}
        line={working ? t("common.agent.working") : (waitingFor ?? (lastText || agentTask(agent)))}
        strong={!working && waitingFor !== null}
        updatedAt={item.updatedAt}
        current={item.key === props.currentKey}
        onSelect={() => props.onSelectAgent(agent.id)}
      />
    </ActionRow>
  );
}

/** Ein Gruppenchat. */
function GroupRow({ item, ...props }: Props & { item: Conversation & { kind: "group" } }) {
  const { t } = useT();
  const { group, members } = item;
  const count = group.members.length;
  return (
    <RenamableRow
      title={group.title}
      inputLabel={t("common.group.renameInput")}
      renameLabel={t("common.group.renameAria", { title: group.title })}
      deleteLabel={t("common.group.deleteAria", { title: group.title })}
      onRename={(title) => props.onRenameGroup(group.id, title)}
      onDelete={() => props.onDeleteGroup(group.id)}
    >
      {(startEditing) => (
        <Row
          figure={<AvatarPair agents={members} />}
          name={group.title}
          line={
            groupLine(group, props.agents, t) ||
            t(count === 1 ? "common.group.members.one" : "common.group.members.other", { count })
          }
          updatedAt={item.updatedAt}
          current={item.key === props.currentKey}
          onSelect={() => props.onSelectGroup(group.id)}
          onDoubleClick={startEditing}
        />
      )}
    </RenamableRow>
  );
}

/** Aufbau einer Zeile: Figur, Name mit Zeit, darunter ein Satz. */
function Row(props: {
  figure: ReactNode;
  name: string;
  line: string;
  /** Hebt den Satz hervor, wenn die Person etwas tun soll. */
  strong?: boolean;
  updatedAt: string | null;
  current: boolean;
  onSelect: () => void;
  onDoubleClick?: () => void;
}) {
  const { locale } = useT();
  return (
    <button
      type="button"
      onClick={props.onSelect}
      onDoubleClick={props.onDoubleClick}
      aria-current={props.current ? "page" : undefined}
      className="flex h-15 min-w-0 flex-1 items-center gap-3 rounded-xl px-3 text-left hover:bg-hover aria-[current=page]:bg-picked"
    >
      {props.figure}
      <span className={`min-w-0 flex-1 ${roomForActions}`}>
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-base leading-tight font-semibold">
            {props.name}
          </span>
          {/* Die Zeit macht den Knöpfen Platz. */}
          {props.updatedAt && (
            <time dateTime={props.updatedAt} className="shrink-0 text-xs text-fg-muted row-active:hidden">
              {formatShort(props.updatedAt, locale)}
            </time>
          )}
        </span>
        <span className={`block truncate text-sm ${props.strong ? "" : "text-fg-muted"}`}>
          {props.line}
        </span>
      </span>
    </button>
  );
}

/** Die letzte Nachricht einer Gruppe mit dem Namen davor. */
function groupLine(group: Group, agents: Agent[], t: Translate): string {
  const last = group.last_message;
  const content = oneLine(last?.content ?? "");
  if (!last || !content) return "";
  if (last.role === "user") return t("common.group.you", { content });
  const name = agents.find((agent) => agent.id === last.agent_id)?.name ?? t("common.group.botName");
  return `${name}: ${content}`;
}

/** Die Aufgabe eines Bots. Bei eigenen Bots ist `label` nur ihr Name, dort sagt die Kurzbeschreibung mehr. */
export function agentTask({ custom, template }: Agent): string {
  return (custom && template.tagline) || template.label;
}
