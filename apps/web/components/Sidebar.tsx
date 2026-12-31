"use client";

import { useContext, useEffect, useRef, useState } from "react";
import type { Agent, Chat, Group } from "@/lib/api";
import { useT, type MessageKey, type Vars } from "@/lib/i18n";
import { WorkingAgents } from "@/lib/useActivity";
import { Avatar, AvatarStack } from "./Avatar";
import { PencilIcon, PlusIcon, SearchIcon, TrashIcon } from "./Icons";
import { pickedEntry } from "./ui";

type Props = {
  /** Ob das Menü auf dem Handy offen ist. */
  menuOpen: boolean;
  agents: Agent[];
  agentId: string | null;
  chats: Chat[];
  chatId: string | null;
  groups: Group[];
  groupId: string | null;
  groupOpen: boolean;
  onSelectAgent: (id: string) => void;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onSelectGroup: (id: string) => void;
  onNewGroup: () => void;
  onRenameGroup: (id: string, title: string) => void;
  onDeleteGroup: (id: string) => void;
  toolsOpen: boolean;
  waitingAgents: string[];
  onEditAgent: (id: string) => void;
  onDeleteAgent: (agent: Agent) => void;
  newAgentOpen: boolean;
  onNewAgent: () => void;
};

type Translate = (key: MessageKey, vars?: Vars) => string;

/**
 * Liste neben der Symbolleiste: Bots, Gruppenchats und Chats. Sie zeigt nur an und meldet Klicks.
 * Die Daten kommen aus Workspace. In niedrigen Fenstern scrollt sie als Ganzes, damit der
 * Verlauf nicht zusammenschrumpft.
 */
export function Sidebar(props: Props) {
  const { t } = useT();
  return (
    <nav
      aria-label={t("common.sidebar.chats")}
      className="flex h-full w-(--list-width) min-w-0 flex-col gap-5 overflow-y-auto px-3 pt-[calc(1.25rem+var(--mac-buttons-height))] pb-2.5"
    >
      <AgentList {...props} />
      <GroupList {...props} groupId={props.toolsOpen ? null : props.groupId} />
      <ChatList {...props} />
    </nav>
  );
}

// Alle drei Listen haben dieselbe kleine Überschrift, damit sie als gleichrangig zu erkennen sind.
const listHeading = "px-2.5 pb-1.5 text-xs font-medium text-fg-subtle";

// Liste, die für sich scrollt. Der kleine Rand innen lässt Platz für den Rahmen, der bei der Bedienung
// mit der Tastatur erscheint, sonst wäre er abgeschnitten.
const scrollList = "-m-1 space-y-px overflow-y-auto p-1";

// Umbenennen und Löschen liegen über dem Ende der Zeile. Platz bekommen sie erst, wenn sie zu sehen sind,
// sonst wären Namen früher abgeschnitten als nötig. Wann das ist, steht bei `row-active` in globals.css.
const roomForActions = "row-active:pr-16";

// Unsichtbare Knöpfe sollen keinen Klick abfangen, der der Zeile gilt.
const rowActions =
  "pointer-events-none absolute flex opacity-0 transition-opacity row-active:pointer-events-auto row-active:opacity-100";

/**
 * Zeile mit Plus und Wort, die etwas Neues anlegt. Ein Plus ohne Wort war zu leicht zu übersehen. Sie
 * steht über der Liste, damit sie bei vielen Einträgen nicht nach unten rutscht.
 */
function AddRow(props: { label: string; current?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-current={props.current ? "page" : undefined}
      className={`mb-px flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg ${pickedEntry} aria-[current=page]:text-fg`}
    >
      <PlusIcon /> {props.label}
    </button>
  );
}

/** Liste der Gruppenchats. */
function GroupList(props: Props) {
  const { t } = useT();
  const { agents, groups, groupId, onNewGroup } = props;
  return (
    <section>
      <h2 className={listHeading}>{t("common.group.title")}</h2>
      <AddRow label={t("common.group.new")} onClick={onNewGroup} />
      {groups.length === 0 ? (
        <p className="px-2.5 text-xs text-fg-subtle">{t("common.group.empty")}</p>
      ) : (
        <ul className={`max-h-60 ${scrollList}`}>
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
    <li className="group relative flex items-center">
      <button
        type="button"
        onClick={props.onSelect}
        onDoubleClick={() => setEditing(true)}
        aria-current={props.current ? "page" : undefined}
        className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-hover ${roomForActions} ${pickedEntry}`}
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
      <span className={`${rowActions} right-1.5`}>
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

/** Die Aufgabe eines Bots. Bei eigenen Bots ist `label` nur ihr Name, dort sagt die Kurzbeschreibung mehr. */
function agentTask({ custom, template }: Agent): string {
  return (custom && template.tagline) || template.label;
}

/** Punkt, der zeigt, dass ein Bot arbeitet oder wartet. In Ruhe hat ein Bot keinen. */
function StatusDot({ working, waiting }: { working: boolean; waiting: boolean }) {
  const { t } = useT();
  if (!working && !waiting) return null;
  const label = t(working ? "common.agent.working" : "common.agent.waiting");
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`h-2 w-2 shrink-0 rounded-full ${working ? "bg-success" : "bg-count"}`}
    />
  );
}

/**
 * Liste der Bots. Unter dem Namen steht immer die Aufgabe, der Punkt rechts zeigt, wer arbeitet oder auf
 * eine Antwort wartet. Ab dem sechsten Bot scrollt sie für sich, damit Gruppenchats und Verlauf im Bild
 * bleiben. Ein halb sichtbarer Bot am Rand zeigt, dass es weitergeht.
 */
function AgentList(props: Props) {
  const { agents, agentId, groupOpen, waitingAgents, onSelectAgent, onEditAgent, onDeleteAgent } = props;
  const { t } = useT();
  const working = useContext(WorkingAgents);
  const list = useRef<HTMLUListElement>(null);

  // Ein neuer Bot kommt ans Ende der Liste. Der gewählte Bot soll trotzdem immer zu sehen sein. Auf
  // dem Handy geht das erst, wenn das Menü offen ist.
  useEffect(() => {
    list.current?.querySelector("[data-selected]")?.scrollIntoView({ block: "nearest" });
  }, [agentId, props.menuOpen]);

  return (
    <section>
      <h2 className={listHeading}>{t("common.sidebar.yourAgents")}</h2>
      <AddRow
        label={t("common.sidebar.newBot")}
        current={props.newAgentOpen}
        onClick={props.onNewAgent}
      />
      <ul ref={list} className={`max-h-[17.5rem] ${scrollList}`}>
        {agents.map((agent) => {
          const isWorking = working.has(agent.id);
          const isWaiting = waitingAgents.includes(agent.id);
          return (
            <li
              key={agent.id}
              data-selected={agent.id === agentId || undefined}
              className="group relative flex items-center"
            >
              <button
                onClick={() => onSelectAgent(agent.id)}
                aria-current={agent.id === agentId && !groupOpen ? "page" : undefined}
                className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-hover ${pickedEntry}`}
              >
                <Avatar agent={agent} />
                {/* Der Name macht den Knöpfen Platz. */}
                <span className={`min-w-0 flex-1 ${roomForActions}`}>
                  <span className="block truncate text-sm font-medium">{agent.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">{agentTask(agent)}</span>
                </span>
                <StatusDot working={isWorking} waiting={isWaiting} />
              </button>
              {/* Die Knöpfe stehen am Rand. Nur ein Punkt schiebt sie nach links, damit er zu sehen bleibt. */}
              <span className={`${rowActions} ${isWorking || isWaiting ? "right-6" : "right-1.5"}`}>
                <button
                  type="button"
                  onClick={() => onEditAgent(agent.id)}
                  aria-label={t("common.agent.editAria", { name: agent.name })}
                  title={t("common.edit")}
                  className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-fg"
                >
                  <PencilIcon />
                </button>
                {/* Einen freigeschalteten Bot löscht nur sein Besitzer. */}
                {agent.owned && (
                  <button
                    type="button"
                    onClick={() => onDeleteAgent(agent)}
                    aria-label={t("common.agent.deleteAria", { name: agent.name })}
                    title={t("common.delete")}
                    className="rounded-md p-1.5 text-fg-subtle hover:bg-hover hover:text-danger"
                  >
                    <TrashIcon />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Chats des gewählten Bots mit Suche. Strg+K springt in das Suchfeld. */
function ChatList(props: Props) {
  const { t } = useT();
  const { agentId, chats, chatId, onSelectChat } = props;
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
    <section className="flex min-h-64 flex-1 flex-col">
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
      <h2 className={listHeading}>{t("common.chat.history")}</h2>
      <div className="-mx-1.5 -mt-1 min-h-0 flex-1 overflow-y-auto px-1.5 pt-1">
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
    <li className="group relative flex items-center">
      <button
        onClick={props.onSelect}
        onDoubleClick={() => setEditing(true)}
        aria-current={props.current ? "page" : undefined}
        className={`h-8 min-w-0 flex-1 truncate rounded-lg px-2.5 text-left text-sm text-fg-muted hover:bg-hover hover:text-fg ${roomForActions} ${pickedEntry} aria-[current=page]:text-fg`}
      >
        {props.chat.title}
      </button>
      <span className={`${rowActions} right-1.5`}>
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
