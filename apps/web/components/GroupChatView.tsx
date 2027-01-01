"use client";

import { Fragment, useEffect, useRef } from "react";
import type { Agent, Group } from "@/lib/api";
import { groupMembers } from "@/lib/conversations";
import { useT } from "@/lib/i18n";
import type { GroupViewMessage } from "@/lib/useGroups";
import { Avatar, AvatarPair, AvatarStack } from "./Avatar";
import { ChatHeader } from "./ChatHeader";
import { ChatTime } from "./ChatTime";
import { botBubble, bubbleWidth, chatColumn, MessageMedia, ownBubble } from "./ChatView";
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
  onBack: () => void;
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
  const members = groupMembers(group, agents);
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
        onBack={props.onBack}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="p-8 text-center text-sm text-fg-muted">{t("chat.loading")}</p>
        ) : messages.length === 0 ? (
          <EmptyState group={group} members={members} />
        ) : (
          <div className={chatColumn}>
            {messages.map((message, index) => (
              <Fragment key={message.key}>
                <ChatTime at={message.created_at} previous={messages[index - 1]?.created_at} />
                <MessageItem message={message} agents={agents} />
              </Fragment>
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
      <AvatarStack agents={members} size={36} max={5} />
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
        <div className={`${ownBubble} ${bubbleWidth(message.content)}`}>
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
    <div>
      <p className="mt-1.5 mb-1.5 ml-13.5 text-sm text-fg-muted">{name}</p>
      {/* Die Figur steht neben der Blase, ein Bild darunter beginnt auf derselben Linie wie der Text. */}
      <div className="flex items-end gap-2.5">
        {agent ? (
          <Avatar agent={agent} size={44} />
        ) : (
          <span aria-hidden className="h-11 w-11 shrink-0 rounded-full bg-active" />
        )}
        {message.pending && !message.content && !message.error ? (
          <div className={`${botBubble} ${bubbleWidth(message.content)}`}>
            <TypingIndicator name={name} />
          </div>
        ) : (
          (message.content || message.error) && (
            <div className={`${botBubble} ${bubbleWidth(message.content)}`}>
              {message.content && <Markdown text={message.content} highlightMentions />}
              {message.error && (
                <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                  {message.error}
                </p>
              )}
            </div>
          )
        )}
      </div>
      {message.agent_id && (
        <div className="ml-13.5">
          <MessageMedia agentId={message.agent_id} items={message.media ?? []} />
        </div>
      )}
    </div>
  );
}

/** Zeigt, welcher Bot gerade antwortet, bis sein erster Text da ist. */
function TypingIndicator({ name }: { name: string }) {
  const { t } = useT();
  return (
    <p className="flex items-center gap-2 text-md text-fg-muted" role="status" aria-live="polite">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
      {t("chat.group.typing", { name })}
    </p>
  );
}
