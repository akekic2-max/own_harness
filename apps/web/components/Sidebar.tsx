"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import type { Chat } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { AddMenu } from "./AddMenu";
import { AreaNav } from "./AreaNav";
import { ConversationList } from "./ConversationList";
import { SearchIcon, SettingsIcon } from "./Icons";
import { sectionHeading } from "./ui";

type Props = ComponentProps<typeof AreaNav> &
  ComponentProps<typeof ConversationList> &
  ComponentProps<typeof AddMenu> & {
    /** Name des offenen Bots und seine Chats. Sie erscheinen nur als Treffer der Suche. */
    agentName: string;
    chats: Chat[];
    onSelectChat: (id: string) => void;
    onOpenSettings: () => void;
  };

/**
 * Die Spalte links: Suche, Bereiche, Bots und Gruppenchats, unten das Profil und die Einstellungen. Auf dem
 * Handy ist sie der Startbildschirm, dort stehen Bereiche und Einstellungen in der Leiste unten. Sie zeigt nur an
 * und meldet Klicks, die Daten kommen aus Workspace.
 */
export function Sidebar(props: Props) {
  const { t } = useT();
  const { name: owner } = useMe();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(needle);
  const items = props.items.filter((item) =>
    matches(item.kind === "bot" ? item.agent.name : item.group.title),
  );
  const chats = needle ? props.chats.filter((chat) => matches(chat.title)) : [];

  return (
    <div className="flex h-full w-full min-w-0 flex-col px-3 pt-[calc(0.75rem+var(--top-gap))] md:w-(--sidebar-width) md:pt-[calc(0.75rem+var(--mac-buttons-height))]">
      <div className="flex items-center gap-2 pb-2.5">
        <SearchField value={query} onChange={setQuery} />
        <AddMenu onNewAgent={props.onNewAgent} onNewGroup={props.onNewGroup} />
      </div>
      {/* In niedrigen Fenstern scrollen Bereiche und Chats zusammen. So bleibt von beiden genug zu sehen. */}
      <div className="-mx-1 min-h-0 flex-1 space-y-5 overflow-y-auto px-1 pt-0.5 pb-3 max-md:pb-(--bottom-bar-height) [scrollbar-width:none]">
        <AreaNav {...props} />
        <nav aria-label={t("common.sidebar.chats")} className="space-y-5">
          <ConversationList {...props} items={items} />
          {chats.length > 0 && (
            <section>
              <h2 className={sectionHeading}>
                {t("common.sidebar.chatsOf", { name: props.agentName })}
              </h2>
              <ul className="space-y-0.5">
                {chats.map((chat) => (
                  <li key={chat.id}>
                    <button
                      type="button"
                      onClick={() => props.onSelectChat(chat.id)}
                      className="h-10 w-full truncate rounded-lg px-3 text-left text-base hover:bg-hover"
                    >
                      {chat.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {items.length + chats.length === 0 && (
            <p className="px-3 text-sm text-fg-muted">{t("common.chat.noResults")}</p>
          )}
        </nav>
      </div>
      <footer className="hidden items-center justify-between gap-2 py-3 md:flex">
        <button
          type="button"
          onClick={props.onOpenSettings}
          aria-label={t("common.sidebar.openSettingsAria", { owner })}
          className="flex h-10 min-w-0 items-center gap-2.5 rounded-full pr-3 pl-1 text-base font-medium hover:bg-hover"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-profile text-sm font-semibold text-on-badge">
            {owner.charAt(0).toUpperCase()}
          </span>
          <span className="truncate">{owner}</span>
        </button>
        <button
          type="button"
          onClick={props.onOpenSettings}
          className="flex h-10 shrink-0 items-center gap-2 rounded-full px-3 text-base font-medium hover:bg-hover"
        >
          <SettingsIcon className="h-5 w-5" />
          {t("common.settings.title")}
        </button>
      </footer>
    </div>
  );
}

/** Suche nach Bots und Chats. Strg+K springt hinein, Escape leert sie. */
function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <label className="group flex h-10 min-w-0 flex-1 cursor-text items-center gap-2.5 rounded-full bg-picked px-3.5 text-base focus-within:ring-2 focus-within:ring-(--ring)">
      <SearchIcon className="h-5 w-5 shrink-0 text-fg-muted" />
      <input
        ref={input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && onChange("")}
        placeholder={t("common.chat.search")}
        aria-label={t("common.chat.search")}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-muted"
      />
      <kbd className="hidden shrink-0 font-sans text-xs text-fg-muted md:group-hover:inline">
        {t("common.chat.searchShortcut")}
      </kbd>
    </label>
  );
}
