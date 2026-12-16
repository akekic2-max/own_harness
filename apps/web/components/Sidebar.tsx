"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent, Chat } from "@/lib/api";
import { Avatar } from "./Avatar";
import { AppsIcon, PencilIcon, PlusIcon, SearchIcon, SettingsIcon, TrashIcon } from "./Icons";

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
  onOpenSettings: () => void;
};

export function Sidebar(props: Props) {
  return (
    <nav className="flex h-full w-72 flex-col gap-6 border-r border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="px-2 pt-1 text-sm font-semibold tracking-tight">Marketing Harness</div>
      <AgentList {...props} />
      <ChatList {...props} />
      <ProfileBar {...props} />
    </nav>
  );
}

function AgentList({ agents, agentId, onSelectAgent }: Props) {
  return (
    <section>
      <h2 className="px-2 pb-1 text-xs font-medium text-neutral-500">Deine Agents</h2>
      <ul className="space-y-0.5">
        {agents.map((agent) => (
          <li key={agent.id}>
            <button
              onClick={() => onSelectAgent(agent.id)}
              aria-current={agent.id === agentId ? "page" : undefined}
              className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-neutral-200/70 aria-[current=page]:bg-neutral-200 dark:hover:bg-neutral-800 dark:aria-[current=page]:bg-neutral-800"
            >
              <Avatar agent={agent} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{agent.name}</span>
                <span className="block truncate text-xs text-neutral-500">
                  {agent.template.label}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const actionButton =
  "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium hover:bg-neutral-200/70 aria-[current=page]:bg-neutral-200 dark:hover:bg-neutral-800 dark:aria-[current=page]:bg-neutral-800";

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
      <label className="mb-3 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-neutral-500 focus-within:bg-neutral-200/70 hover:bg-neutral-200/70 dark:focus-within:bg-neutral-800 dark:hover:bg-neutral-800">
        <SearchIcon />
        <input
          ref={search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && setQuery("")}
          placeholder="Chats durchsuchen"
          aria-label="Chats durchsuchen"
          className="min-w-0 flex-1 bg-transparent text-neutral-900 outline-none placeholder:text-neutral-500 dark:text-neutral-100"
        />
        <kbd className="hidden rounded border border-neutral-300 px-1 text-[10px] text-neutral-400 md:inline dark:border-neutral-700">
          Strg K
        </kbd>
      </label>
      <h2 className="px-2 pb-1 text-xs font-medium text-neutral-500">Verlauf</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <p className="px-2 text-xs text-neutral-500">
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
          className="w-full rounded-lg border border-neutral-300 bg-white px-2 py-1 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-950"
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
        className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-sm text-neutral-700 hover:bg-neutral-200/70 aria-[current=page]:bg-neutral-200 aria-[current=page]:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:aria-[current=page]:bg-neutral-800 dark:aria-[current=page]:text-white"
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
          className="rounded p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white"
        >
          <PencilIcon />
        </button>
        <button
          onClick={props.onDelete}
          aria-label={`Chat „${props.chat.title}“ löschen`}
          title="Löschen"
          className="rounded p-1 text-neutral-400 hover:text-red-600"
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
        className="flex min-w-0 flex-1 items-center gap-2 rounded-full py-1 pr-2 text-left hover:bg-neutral-200/70 dark:hover:bg-neutral-800"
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
        className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-200 aria-pressed:bg-neutral-200 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:aria-pressed:bg-neutral-800"
      >
        {props.children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-neutral-800 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-has-[:focus-visible]:opacity-100 group-hover:opacity-100"
      >
        {props.label}
      </span>
    </span>
  );
}
