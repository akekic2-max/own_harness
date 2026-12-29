"use client";

import { useEffect, useRef } from "react";
import type { Agent, Group } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { GroupViewMessage } from "@/lib/useGroups";
import { Avatar, AvatarStack } from "./Avatar";
import { MessageMedia } from "./ChatView";
import { GroupComposer } from "./GroupComposer";
import { ChevronIcon, MenuIcon, PanelIcon } from "./Icons";
import { Markdown, MentionText } from "./Markdown";

type Props = {
  group: Group;
  agents: Agent[];
  messages: GroupViewMessage[];
  loading: boolean;
  streaming: boolean;
  limitReached: boolean;
  sendError: string | null;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onOpenMenu: () => void;
  onSend: (text: string) => void;
  onStop: () => void;
};

/**
 * Der Verlauf eines Gruppenchats. Anders als im normalen Chat steht an jeder Antwort, welcher Bot
 * spricht.
 */
export function GroupChatView(props: Props) {
  const { group, agents, messages, loading, streaming, panelOpen } = props;
  const { t } = useT();
  const members = group.members
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent): agent is Agent => Boolean(agent));
  const end = useRef<HTMLDivElement>(null);

  // Bei neuem Text immer ans Ende rollen.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, loading]);

  return (
    <>
      <header className="flex items-center gap-2 px-4 py-3 md:hidden">
        <button type="button" aria-label={t("chat.group.menu")} onClick={props.onOpenMenu}>
          <MenuIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label={t("chat.group.toggleBots")}
          aria-pressed={panelOpen}
          onClick={props.onTogglePanel}
          className="flex min-w-0 items-center gap-2 text-sm font-medium"
        >
          <AvatarStack agents={members} size="xs" max={3} />
          <span className="truncate">{group.title}</span>
        </button>
      </header>

      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 hidden items-center justify-center px-4 py-3 md:flex">
        <button
          type="button"
          aria-label={t("chat.group.toggleBots")}
          aria-pressed={panelOpen}
          onClick={props.onTogglePanel}
          className="pointer-events-auto flex max-w-[60%] min-w-0 items-center gap-2 rounded-full border border-stroke bg-raised/80 py-1 pr-3 pl-1 text-sm font-semibold shadow-pop backdrop-blur-xl hover:border-stroke-strong"
        >
          <AvatarStack agents={members} size="xs" max={4} />
          <span className="truncate">{group.title}</span>
          <ChevronIcon
            className={`h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform ${
              panelOpen ? "rotate-90" : "-rotate-90"
            }`}
          />
        </button>
        <button
          type="button"
          aria-label={t("chat.group.toggleBots")}
          aria-pressed={panelOpen}
          onClick={props.onTogglePanel}
          className={`pointer-events-auto absolute ${panelOpen ? "right-3" : "right-[calc(0.75rem+var(--window-buttons))]"} flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg aria-pressed:text-fg`}
        >
          <PanelIcon />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto md:pt-12 md:[mask-image:linear-gradient(to_bottom,transparent_0.5rem,black_3.75rem)]">
        {loading ? (
          <p className="p-8 text-center text-sm text-fg-muted">{t("chat.loading")}</p>
        ) : messages.length === 0 ? (
          <EmptyState group={group} members={members} />
        ) : (
          <div className="mx-auto w-full max-w-(--chat-width) space-y-7 px-5 py-8">
            {messages.map((message) => (
              <MessageItem key={message.key} message={message} agents={agents} />
            ))}
            <div ref={end} />
          </div>
        )}
      </div>

      {props.limitReached && (
        <p className="mx-auto w-full max-w-(--chat-width) px-4 pb-2 text-center text-xs text-fg-muted">
          {t("chat.group.limit")}
        </p>
      )}
      {props.sendError && (
        <p
          role="alert"
          className="mx-auto w-full max-w-(--chat-width) px-4 pb-2 text-sm text-danger"
        >
          {props.sendError}
        </p>
      )}

      <GroupComposer
        key={group.id}
        groupTitle={group.title}
        members={members}
        streaming={streaming}
        onSend={props.onSend}
        onStop={props.onStop}
      />
    </>
  );
}

/** Startbild eines neuen Gruppenchats mit den Bots, die mitmachen. */
function EmptyState({ group, members }: { group: Group; members: Agent[] }) {
  const { t } = useT();
  return (
    <div className="mx-auto flex h-full w-full max-w-(--chat-width) flex-col items-center justify-center gap-5 px-4 text-center">
      <AvatarStack agents={members} size="md" max={5} />
      <div>
        <h1 className="text-3xl font-semibold">{group.title}</h1>
        <p className="mt-2 text-fg-muted">{t("chat.group.emptyHint")}</p>
      </div>
    </div>
  );
}

/**
 * Eine Nachricht der Person oder eines Bots. Ein gelöschter Bot behält seinen Namen, wenn er
 * bekannt ist, aber kein Bild.
 */
function MessageItem({
  message,
  agents,
}: {
  message: GroupViewMessage;
  agents: Agent[];
}) {
  const { t } = useT();
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[min(85%,36rem)] whitespace-pre-wrap rounded-[1.25rem] bg-active px-4 py-2.5 text-[0.9375rem] leading-relaxed">
          <MentionText text={message.content} />
        </div>
      </div>
    );
  }
  const agent = message.agent_id
    ? (agents.find((entry) => entry.id === message.agent_id) ?? null)
    : null;
  const name = agent?.name ?? message.agentName ?? t("chat.group.fallbackName");
  return (
    <div className="flex gap-3">
      {agent ? (
        <Avatar agent={agent} size="sm" />
      ) : (
        <span aria-hidden className="h-7 w-7 shrink-0 rounded-full bg-active" />
      )}
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-sm font-medium">{name}</p>
        {message.pending && !message.content && !message.error ? (
          <TypingIndicator name={name} />
        ) : (
        <div className="rounded-2xl rounded-tl-md border border-stroke bg-card px-4 py-3 leading-relaxed">
          {message.content && <Markdown text={message.content} highlightMentions />}
          {message.agent_id && message.media && message.media.length > 0 && (
            <MessageMedia agentId={message.agent_id} items={message.media} />
          )}
          {message.error && (
            <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
              {message.error}
            </p>
          )}
        </div>
        )}
      </div>
    </div>
  );
}

/** Zeigt, welcher Bot gerade antwortet, bis sein erster Text da ist. */
function TypingIndicator({ name }: { name: string }) {
  const { t } = useT();
  return (
    <p className="flex items-center gap-2 text-sm text-fg-muted" role="status" aria-live="polite">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
      {t("chat.group.typing", { name })}
    </p>
  );
}
