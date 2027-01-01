"use client";

import { useEffect, useRef } from "react";
import type { Agent, Group } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { GroupViewMessage } from "@/lib/useGroups";
import { Avatar, AvatarPair, AvatarStack } from "./Avatar";
import { ChatHeader } from "./ChatHeader";
import { botBubble, MessageMedia, ownBubble } from "./ChatView";
import { GroupComposer } from "./GroupComposer";
import { Markdown, MentionText } from "./Markdown";

type Props = {
  group: Group;
  /** Unter diesem Namen bleibt die angefangene Nachricht liegen. */
  draftKey: string;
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
  const { group, agents, messages, loading, streaming } = props;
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
      <ChatHeader
        figure={<AvatarPair agents={members} />}
        title={group.title}
        text={members.map((agent) => agent.name).join(", ")}
        openLabel={t("chat.group.toggleBots")}
        onOpen={props.onTogglePanel}
        opened={props.panelOpen}
        onOpenMenu={props.onOpenMenu}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-8 text-center text-sm text-fg-muted">{t("chat.loading")}</p>
        ) : messages.length === 0 ? (
          <EmptyState group={group} members={members} />
        ) : (
          <div className="mx-auto w-full max-w-(--chat-width) space-y-5 px-5 py-6">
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
        key={props.draftKey}
        draftKey={props.draftKey}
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
        <h1 className="text-3xl font-bold">{group.title}</h1>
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
        <div className={ownBubble}>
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
          <div className={botBubble}>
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
