"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent, Chat } from "@/lib/api";
import { Avatar } from "./Avatar";
import {
  AppsIcon,
  BookIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  TrashIcon,
} from "./Icons";

type Props = {
  agents: Agent[];
  agentId: string | null;
  chats: Chat[];
  chatId: string | null;
  onSelectAgent: (id: string) => void;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  toolsOpen: boolean;
  onOpenTools: () => void;
  knowledgeOpen: boolean;
  onOpenKnowledge: () => void;
  onOpenSettings: () => void;
  onEditAgent: (id: string) => void;
  onNewAgent: () => void;
};

export function Sidebar(props: Props) {
  return (
    <nav className="flex h-full w-(--sidebar-width) shrink-0 flex-col gap-6 bg-chrome p-3">
      <div className="space-y-0.5 pt-1">
        <button
          type="button"
          onClick={props.onNewAgent}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium hover:bg-hover"
        >
          <PlusIcon />
          Neuer Bot
        </button>
        <button
          type="button"
          onClick={props.onOpenKnowledge}
          aria-current={props.knowledgeOpen ? "page" : undefined}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm font-medium hover:bg-hover aria-[current=page]:bg-active"
        >
          <BookIcon />
          Wissen
        </button>
      </div>
      <AgentList {...props} />
      <ChatList {...props} />
      <ProfileBar {...props} />
    </nav>
  );
}

function AgentList({ agents, agentId, onSelectAgent, onEditAgent }: Props) {
  return (
    <section>
      <h2 className="px-2 pb-1 text-xs font-medium text-fg-muted">Deine Agents</h2>
      <ul className="space-y-0.5">
        {agents.map((agent) => (
          <li key={agent.id} className="group flex items-center">
            <button
              onClick={() => onSelectAgent(agent.id)}
              aria-current={agent.id === agentId ? "page" : undefined}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-hover aria-[current=page]:bg-active"
            >
              <Avatar agent={agent} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{agent.name}</span>
                <span className="block truncate text-xs text-fg-muted">
                  {agent.template.label}
                </span>
              </span>
            </button>
            <span className="ml-1 flex shrink-0 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <button
                type="button"
                onClick={() => onEditAgent(agent.id)}
                aria-label={`Agent ${agent.name} bearbeiten`}
                title="Bearbeiten"
                className="rounded p-1 text-fg-muted hover:bg-hover hover:text-fg"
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
  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium hover:bg-hover aria-[current=page]:bg-active";

function ChatList(props: Props) {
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
      <button onClick={onNewChat} className={`${actionButton} mb-1`}>
        <PlusIcon /> Neuer Chat
      </button>
      <label className="mb-3 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-fg-muted focus-within:bg-hover hover:bg-hover">
        <SearchIcon />
        <input
          ref={search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && setQuery("")}
          placeholder="Chats durchsuchen"
          aria-label="Chats durchsuchen"
          className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-fg-muted"
        />
        <kbd className="hidden rounded border border-stroke px-1 text-[10px] text-fg-muted md:inline">
          Strg K
        </kbd>
      </label>
      <h2 className="px-2 pb-1 text-xs font-medium text-fg-muted">Verlauf</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <p className="px-2 text-xs text-fg-muted">
            {needle ? "Keine Treffer" : "Noch keine Chats"}
          </p>
        )}
        <ul className="space-y-0.5">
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

function ChatItem(props: {
  chat: Chat;
  current: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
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
          aria-label="Neuer Name für den Chat"
          className="w-full rounded-lg border border-stroke bg-card px-2 py-1 text-sm outline-none"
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
        className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-sm hover:bg-hover aria-[current=page]:bg-active"
      >
        {props.chat.title}
      </button>
      <span className="ml-1 flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
        <button
          onClick={() => {
            setTitle(props.chat.title);
            setEditing(true);
          }}
          aria-label={`Chat „${props.chat.title}“ umbenennen`}
          title="Umbenennen"
          className="rounded p-1 text-fg-muted hover:text-fg"
        >
          <PencilIcon />
        </button>
        <button
          onClick={props.onDelete}
          aria-label={`Chat „${props.chat.title}“ löschen`}
          title="Löschen"
          className="rounded p-1 text-fg-muted hover:text-red-600"
        >
          <TrashIcon />
        </button>
      </span>
    </li>
  );
}

function ProfileBar({ agents, agentId, toolsOpen, onOpenTools, onOpenSettings }: Props) {
  const owner = agents.find((a) => a.id === agentId)?.owner ?? "";
  return (
    <div className="mt-auto flex items-center gap-2 px-1">
      <button
        onClick={onOpenSettings}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-full py-1 pr-2 text-left hover:bg-hover"
        aria-label={`${owner}: Einstellungen öffnen`}
      >
        <span
          aria-hidden
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-600 text-sm font-semibold text-white"
        >
          {owner.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{owner}</span>
      </button>
      <IconButton label="Einstellungen" onClick={onOpenSettings}>
        <SettingsIcon />
      </IconButton>
      <IconButton label="Apps verbinden" onClick={onOpenTools} active={toolsOpen}>
        <AppsIcon />
      </IconButton>
    </div>
  );
}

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
        className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover aria-pressed:bg-active"
      >
        {props.children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-fg px-2 py-1 text-xs text-chrome opacity-0 transition-opacity group-has-[:focus-visible]:opacity-100 group-hover:opacity-100"
      >
        {props.label}
      </span>
    </span>
  );
}
