"use client";

import type { Agent, Chat } from "@/lib/api";
import { Avatar } from "./Avatar";
import { PlugIcon, PlusIcon, SunMoonIcon, TrashIcon } from "./Icons";

type Props = {
  agents: Agent[];
  agentId: string | null;
  chats: Chat[];
  chatId: string | null;
  onSelectAgent: (id: string) => void;
  onSelectChat: (id: string) => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  toolsOpen: boolean;
  onOpenTools: () => void;
};

export function Sidebar(props: Props) {
  return (
    <nav className="flex h-full w-72 flex-col gap-6 border-r border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="px-2 pt-1 text-sm font-semibold tracking-tight">Marketing Harness</div>
      <AgentList {...props} />
      <ChatList {...props} />
      <ThemeToggle />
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
  const { agentId, chats, chatId, onSelectChat, onNewChat, onDeleteChat } = props;
  if (!agentId) return null;
  return (
    <section className="min-h-0 flex-1 overflow-y-auto">
      <button onClick={onNewChat} className={actionButton}>
        <PlusIcon /> Neuer Chat
      </button>
      <button
        onClick={props.onOpenTools}
        aria-current={props.toolsOpen ? "page" : undefined}
        className={`${actionButton} mb-2`}
      >
        <PlugIcon /> Tools
      </button>
      <h2 className="px-2 pb-1 text-xs font-medium text-neutral-500">Verlauf</h2>
      {chats.length === 0 && <p className="px-2 text-xs text-neutral-500">Noch keine Chats</p>}
      <ul className="space-y-0.5">
        {chats.map((chat) => (
          <li key={chat.id} className="group flex items-center">
            <button
              onClick={() => onSelectChat(chat.id)}
              aria-current={chat.id === chatId && !props.toolsOpen ? "page" : undefined}
              className="min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-sm text-neutral-700 hover:bg-neutral-200/70 aria-[current=page]:bg-neutral-200 aria-[current=page]:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:aria-[current=page]:bg-neutral-800 dark:aria-[current=page]:text-white"
            >
              {chat.title}
            </button>
            <button
              onClick={() => onDeleteChat(chat.id)}
              aria-label={`Chat „${chat.title}“ löschen`}
              className="ml-1 rounded p-1 text-neutral-400 opacity-0 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
            >
              <TrashIcon />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ThemeToggle() {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("theme", dark ? "dark" : "light");
  }
  return (
    <button
      onClick={toggle}
      className="mt-auto flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-neutral-600 hover:bg-neutral-200/70 dark:text-neutral-400 dark:hover:bg-neutral-800"
    >
      <SunMoonIcon /> Hell / Dunkel
    </button>
  );
}
