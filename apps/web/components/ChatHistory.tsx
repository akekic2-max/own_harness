"use client";

import type { Chat } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { RenamableRow, roomForActions } from "./EditableRow";
import { ClockIcon, PlusIcon } from "./Icons";
import { useFloatingMenu } from "./useFloatingMenu";
import { tabAction } from "./ui";

/** Knopf „Verlauf“, am Computer neben den Tabs und auf dem Handy oben im Chat. Er zeigt alle Chats mit diesem Bot. */
export function ChatHistory(props: {
  chats: Chat[];
  chatId: string | null;
  onNew: () => void;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const { t } = useT();
  const { root, button, open, position, show, close, onEscape } = useFloatingMenu("down");
  return (
    <div ref={root} onKeyDown={onEscape}>
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : show())}
        aria-expanded={open}
        className={`${tabAction} max-md:h-10 max-md:px-2.5 max-md:text-fg`}
      >
        <ClockIcon className="h-5 w-5" />
        {/* In schmalen Fenstern reicht das Symbol, sonst bliebe für Namen und Tabs zu wenig Platz. */}
        <span className="max-lg:sr-only">{t("common.chat.history")}</span>
      </button>
      {position && (
        <div
          role="group"
          aria-label={t("common.chat.history")}
          style={position}
          className="fixed z-50 w-80 max-w-[calc(100vw-2rem)] animate-pop overflow-y-auto rounded-2xl bg-raised p-1.5 shadow-pop"
        >
          {/* Am Computer steht „Neuer Chat“ neben den Tabs, die es auf dem Handy nicht gibt. */}
          <button
            type="button"
            onClick={() => {
              close();
              props.onNew();
            }}
            className="flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-base font-medium hover:bg-hover md:hidden"
          >
            <PlusIcon className="h-5 w-5" /> {t("common.chat.new")}
          </button>
          {props.chats.length === 0 && (
            <p className="px-3 py-2 text-sm text-fg-muted">{t("common.chat.empty")}</p>
          )}
          <ul className="space-y-0.5">
            {props.chats.map((chat) => (
              <RenamableRow
                key={chat.id}
                title={chat.title}
                inputLabel={t("common.chat.renameInput")}
                renameLabel={t("common.chat.renameAria", { title: chat.title })}
                deleteLabel={t("common.chat.deleteAria", { title: chat.title })}
                onRename={(title) => props.onRename(chat.id, title)}
                onDelete={() => props.onDelete(chat.id)}
              >
                {() => (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      props.onSelect(chat.id);
                    }}
                    aria-current={chat.id === props.chatId ? "page" : undefined}
                    className={`h-11 min-w-0 flex-1 truncate rounded-lg px-3 text-left text-base hover:bg-hover aria-[current=page]:bg-active aria-[current=page]:font-semibold ${roomForActions}`}
                  >
                    {chat.title}
                  </button>
                )}
              </RenamableRow>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
