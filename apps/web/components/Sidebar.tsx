"use client";

import { useContext, useEffect, useRef, useState } from "react";
import type { Agent, Chat, Group } from "@/lib/api";
import { useT, type MessageKey, type Vars } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { WorkingAgents } from "@/lib/useActivity";
import { Avatar, AvatarStack } from "./Avatar";
import {
  AppsIcon,
  BookIcon,
  CheckIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TargetIcon,
  TrashIcon,
} from "./Icons";

type Props = {
  agents: Agent[];
  agentId: string | null;
  chats: Chat[];
  chatId: string | null;
  groups: Group[];
  groupId: string | null;
  groupOpen: boolean;
  onSelectAgent: (id: string) => void;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onSelectGroup: (id: string) => void;
  onNewGroup: () => void;
  onRenameGroup: (id: string, title: string) => void;
  onDeleteGroup: (id: string) => void;
  toolsOpen: boolean;
  onOpenTools: () => void;
  knowledgeOpen: boolean;
  onOpenKnowledge: () => void;
  goalsOpen: boolean;
  waitingGoals: number;
  waitingAgents: string[];
  onOpenGoals: () => void;
  pendingApprovals: number;
  approvalsOpen: boolean;
  onOpenApprovals: () => void;
  onOpenSettings: () => void;
  onEditAgent: (id: string) => void;
  newAgentOpen: boolean;
  onNewAgent: () => void;
};

type Translate = (key: MessageKey, vars?: Vars) => string;

/**
 * Leiste links: neuer Bot und die gemeinsamen Bereiche, darunter Bots, Gruppenchats und Chats,
 * unten das Profil. Sie zeigt nur an und meldet Klicks. Die Daten kommen aus Workspace.
 */
export function Sidebar(props: Props) {
  const { t } = useT();
  return (
    <nav className="flex h-full w-(--sidebar-width) shrink-0 flex-col gap-5 bg-chrome px-2.5 pt-3 pb-2.5">
      <div className="space-y-px">
        <button
          type="button"
          onClick={props.onNewAgent}
          aria-current={props.newAgentOpen ? "page" : undefined}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
        >
          <PlusIcon />
          {t("common.sidebar.newBot")}
        </button>
        <button
          type="button"
          onClick={props.onOpenKnowledge}
          aria-current={props.knowledgeOpen ? "page" : undefined}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
        >
          <BookIcon />
          {t("common.sidebar.knowledge")}
        </button>
        <button
          type="button"
          onClick={props.onOpenGoals}
          aria-current={props.goalsOpen ? "page" : undefined}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
        >
          <TargetIcon />
          <span className="min-w-0 flex-1 truncate">{t("common.sidebar.goals")}</span>
          {props.waitingGoals > 0 && (
            <span
              aria-label={t(
                props.waitingGoals === 1
                  ? "common.sidebar.waiting.one"
                  : "common.sidebar.waiting.other",
                { count: props.waitingGoals },
              )}
              className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1 text-2xs leading-none font-semibold text-accent-fg tabular-nums"
            >
              {props.waitingGoals > 99 ? "99+" : props.waitingGoals}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={props.onOpenApprovals}
          aria-current={props.approvalsOpen ? "page" : undefined}
          className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
        >
          <CheckIcon />
          <span className="min-w-0 flex-1 truncate">{t("common.sidebar.approvals")}</span>
          {props.pendingApprovals > 0 && (
            <span
              aria-label={t("common.sidebar.approvals.count", { count: props.pendingApprovals })}
              className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1 text-2xs leading-none font-semibold text-accent-fg tabular-nums"
            >
              {props.pendingApprovals > 99 ? "99+" : props.pendingApprovals}
            </span>
          )}
        </button>
      </div>
      <AgentList {...props} />
      <GroupList {...props} groupId={props.toolsOpen ? null : props.groupId} />
      <ChatList {...props} />
      <ProfileBar {...props} />
    </nav>
  );
}

/** Liste der Gruppenchats. */
function GroupList(props: Props) {
  const { t } = useT();
  const { agents, groups, groupId, onNewGroup } = props;
  return (
    <section>
      <div className="flex items-center justify-between gap-2 px-2.5 pb-1.5">
        <h2 className="text-xs font-medium text-fg-subtle">{t("common.group.title")}</h2>
        <button
          type="button"
          onClick={onNewGroup}
          aria-label={t("common.group.new")}
          title={t("common.group.new")}
          className="-mr-1 flex h-6 w-6 items-center justify-center rounded-md text-fg-subtle hover:bg-hover hover:text-fg"
        >
          <PlusIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="px-2.5 text-xs text-fg-subtle">{t("common.group.empty")}</p>
      ) : (
        <ul className="max-h-60 space-y-px overflow-y-auto">
          {groups.map((group) => (
            <GroupItem
              key={group.id}
              group={group}
              agents={agents}
              current={group.id === groupId}
              onSelect={() => props.onSelectGroup(group.id)}
              onRename={(title) => props.onRenameGroup(group.id, title)}
              onDelete={() => props.onDeleteGroup(group.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Ein Gruppenchat. Doppelklick benennt ihn um. */
function GroupItem(props: {
  group: Group;
  agents: Agent[];
  current: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(props.group.title);

  // Ändert sich der Titel von außen, zieht das Feld nach, aber nie während man tippt.
  useEffect(() => {
    if (!editing) setTitle(props.group.title);
  }, [props.group.title, editing]);

  // Enter und Verlassen des Feldes speichern, Escape verwirft.
  function finish(save: boolean) {
    setEditing(false);
    const trimmed = title.trim();
    if (save && trimmed && trimmed !== props.group.title) props.onRename(trimmed);
    else setTitle(props.group.title);
  }

  if (editing) {
    return (
      <li>
        <input
          autoFocus
          value={title}
          maxLength={80}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            if (event.key === "Escape") finish(false);
          }}
          aria-label={t("common.group.renameInput")}
          className="focus-field h-8 w-full rounded-lg border border-stroke bg-field px-2.5 text-sm"
        />
      </li>
    );
  }

  const members = props.group.members
    .map((id) => props.agents.find((agent) => agent.id === id))
    .filter((agent): agent is Agent => Boolean(agent));
  const preview = groupPreview(props.group, props.agents, t);
  const count = props.group.members.length;

  return (
    <li className="group flex items-center">
      <button
        type="button"
        onClick={props.onSelect}
        onDoubleClick={() => setEditing(true)}
        aria-current={props.current ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-hover aria-[current=page]:bg-active"
      >
        <AvatarStack agents={members} size="xs" max={3} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{props.group.title}</span>
          <span className="block truncate text-xs text-fg-subtle">
            {preview ||
              t(count === 1 ? "common.group.members.one" : "common.group.members.other", { count })}
          </span>
        </span>
      </button>
      <span className="ml-0.5 flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          onClick={() => {
            setTitle(props.group.title);
            setEditing(true);
          }}
          aria-label={t("common.group.renameAria", { title: props.group.title })}
          title={t("common.rename")}
          className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-fg"
        >
          <PencilIcon />
        </button>
        <button
          type="button"
          onClick={props.onDelete}
          aria-label={t("common.group.deleteAria", { title: props.group.title })}
          title={t("common.delete")}
          className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-danger"
        >
          <TrashIcon />
        </button>
      </span>
    </li>
  );
}

/** Die letzte Nachricht mit Namen davor, als eine Zeile. */
function groupPreview(group: Group, agents: Agent[], t: Translate): string {
  const last = group.last_message;
  if (!last) return "";
  const content = last.content.replace(/\s+/g, " ").trim();
  if (!content) return "";
  if (last.role === "user") return t("common.group.you", { content });
  const name = agents.find((agent) => agent.id === last.agent_id)?.name ?? t("common.group.botName");
  return `${name}: ${content}`;
}

/** Was der Bot gerade macht. In Ruhe steht hier seine Aufgabe, außer sie ist schon sein Name. */
function AgentStatus({ agent, working, waiting }: { agent: Agent; working: boolean; waiting: boolean }) {
  const { t } = useT();
  const line = "block truncate text-xs";
  if (working)
    return <span className={`${line} font-medium text-success`}>{t("common.agent.working")}</span>;
  if (waiting)
    return <span className={`${line} font-medium text-warning`}>{t("common.agent.waiting")}</span>;
  const { label } = agent.template;
  return (
    <span className={`${line} text-fg-subtle`}>
      {label === agent.name ? t("common.agent.ready") : label}
    </span>
  );
}

/** Liste der Bots. Figur und Zeile darunter zeigen, wer arbeitet oder auf eine Antwort wartet. */
function AgentList({ agents, agentId, groupOpen, waitingAgents, onSelectAgent, onEditAgent }: Props) {
  const { t } = useT();
  const working = useContext(WorkingAgents);
  return (
    <section>
      <h2 className="px-2.5 pb-1.5 text-xs font-medium text-fg-subtle">{t("common.sidebar.yourAgents")}</h2>
      <ul className="space-y-px">
        {agents.map((agent) => (
          <li key={agent.id} className="group relative flex items-center">
            <button
              onClick={() => onSelectAgent(agent.id)}
              aria-current={agent.id === agentId && !groupOpen ? "page" : undefined}
              className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-hover aria-[current=page]:bg-active"
            >
              <Avatar agent={agent} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{agent.name}</span>
                <AgentStatus
                  agent={agent}
                  working={working.has(agent.id)}
                  waiting={waitingAgents.includes(agent.id)}
                />
              </span>
            </button>
            <span className="absolute right-1.5 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <button
                type="button"
                onClick={() => onEditAgent(agent.id)}
                aria-label={t("common.agent.editAria", { name: agent.name })}
                title={t("common.edit")}
                className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-fg"
              >
                <PencilIcon />
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const actionButton =
  "flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg";

/** Chats des gewählten Bots mit Suche. Strg+K springt in das Suchfeld. */
function ChatList(props: Props) {
  const { t } = useT();
  const { agentId, chats, chatId, onSelectChat, onNewChat } = props;
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!agentId) return null;
  const needle = query.trim().toLowerCase();
  const visible = needle ? chats.filter((c) => c.title.toLowerCase().includes(needle)) : chats;
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <button onClick={onNewChat} className={`${actionButton} mb-px`}>
        <PlusIcon /> {t("common.chat.new")}
      </button>
      <label className="mb-4 flex h-9 cursor-text items-center gap-2.5 rounded-lg px-2.5 text-sm text-fg-muted transition-colors focus-within:bg-hover focus-within:text-fg hover:bg-hover">
        <SearchIcon />
        <input
          ref={search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && setQuery("")}
          placeholder={t("common.chat.search")}
          aria-label={t("common.chat.search")}
          className="min-w-0 flex-1 bg-transparent font-medium text-fg outline-none placeholder:text-fg-muted"
        />
        <kbd className="hidden rounded-sm border border-stroke px-1 py-px text-2xs leading-none text-fg-subtle md:inline">
          {t("common.chat.searchShortcut")}
        </kbd>
      </label>
      <h2 className="px-2.5 pb-1.5 text-xs font-medium text-fg-subtle">{t("common.chat.history")}</h2>
      <div className="-mr-1.5 min-h-0 flex-1 overflow-y-auto pr-1.5">
        {visible.length === 0 && (
          <p className="px-2.5 text-xs text-fg-subtle">
            {needle ? t("common.chat.noResults") : t("common.chat.empty")}
          </p>
        )}
        <ul className="space-y-px pb-2">
          {visible.map((chat) => (
            <ChatItem
              key={chat.id}
              chat={chat}
              current={chat.id === chatId && !props.toolsOpen}
              onSelect={() => onSelectChat(chat.id)}
              onRename={(title) => props.onRenameChat(chat.id, title)}
              onDelete={() => props.onDeleteChat(chat.id)}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Ein Chat. Doppelklick benennt ihn um. */
function ChatItem(props: {
  chat: Chat;
  current: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(props.chat.title);

  function finish(save: boolean) {
    setEditing(false);
    const trimmed = title.trim();
    if (save && trimmed && trimmed !== props.chat.title) props.onRename(trimmed);
    else setTitle(props.chat.title);
  }

  if (editing) {
    return (
      <li>
        <input
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            if (event.key === "Escape") finish(false);
          }}
          aria-label={t("common.chat.renameInput")}
          className="focus-field h-8 w-full rounded-lg border border-stroke bg-field px-2.5 text-sm"
        />
      </li>
    );
  }
  return (
    <li className="group flex items-center">
      <button
        onClick={props.onSelect}
        onDoubleClick={() => setEditing(true)}
        aria-current={props.current ? "page" : undefined}
        className="h-8 min-w-0 flex-1 truncate rounded-lg px-2.5 text-left text-sm text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
      >
        {props.chat.title}
      </button>
      <span className="ml-0.5 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button
          onClick={() => {
            setTitle(props.chat.title);
            setEditing(true);
          }}
          aria-label={t("common.chat.renameAria", { title: props.chat.title })}
          title={t("common.rename")}
          className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-fg"
        >
          <PencilIcon />
        </button>
        <button
          onClick={props.onDelete}
          aria-label={t("common.chat.deleteAria", { title: props.chat.title })}
          title={t("common.delete")}
          className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-danger"
        >
          <TrashIcon />
        </button>
      </span>
    </li>
  );
}

/** Unten: eigener Name mit Einstellungen und daneben „Apps verbinden“. */
function ProfileBar({ toolsOpen, onOpenTools, onOpenSettings }: Props) {
  const { t } = useT();
  const { name: owner } = useMe();
  return (
    <div className="mt-auto flex items-center gap-1 border-t border-stroke pt-2.5">
      <button
        onClick={onOpenSettings}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pr-2 pl-1.5 text-left hover:bg-hover"
        aria-label={t("common.sidebar.openSettingsAria", { owner })}
      >
        <span
          aria-hidden
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-fg"
        >
          {owner.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{owner}</span>
      </button>
      <IconButton label={t("common.settings.title")} onClick={onOpenSettings}>
        <SettingsIcon />
      </IconButton>
      <IconButton label={t("common.sidebar.connectApps")} onClick={onOpenTools} active={toolsOpen}>
        <AppsIcon />
      </IconButton>
    </div>
  );
}

/** Knopf mit Symbol. Seine Beschriftung erscheint beim Darüberfahren. */
function IconButton(props: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <span className="group relative">
      <button
        onClick={props.onClick}
        aria-label={props.label}
        aria-pressed={props.active}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg aria-pressed:bg-active aria-pressed:text-fg"
      >
        {props.children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-primary px-2 py-1 text-xs font-medium text-primary-fg opacity-0 shadow-pop transition-opacity delay-150 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100"
      >
        {props.label}
      </span>
    </span>
  );
}
