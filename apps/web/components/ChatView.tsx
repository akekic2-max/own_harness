"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  type Agent,
  type ApprovalDecision,
  type Consult,
  type MediaItem,
  type Message,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ApprovalCard } from "./ApprovalCard";
import { Avatar } from "./Avatar";
import { CheckIcon, ChevronIcon, CopyIcon, RefreshIcon, SkillIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { SaveSkillDialog } from "./SaveSkillDialog";

type Props = {
  agent: Agent;
  agents?: Agent[];
  chatId: string | null;
  messages: Message[];
  activity: string | null;
  streaming: boolean;
  onSuggestion: (text: string) => void;
  onRegenerate: () => void;
  onDecide: (approvalId: string, decision: ApprovalDecision) => void;
};

/** Der Verlauf eines Chats. Ein leerer Chat zeigt den Bot und seine Vorschläge. */
export function ChatView(props: Props) {
  const { agent, messages, activity, streaming, onSuggestion } = props;
  const { t } = useT();
  const [savingSkill, setSavingSkill] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Bei neuem Text immer ans Ende rollen.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, activity]);

  if (messages.length === 0) {
    return <EmptyState agent={agent} onSuggestion={onSuggestion} />;
  }
  return (
    <div className="mx-auto w-full max-w-(--chat-width) space-y-9 px-5 py-8">
      {messages.map((message, index) => (
        <MessageBubble
          key={index}
          agent={agent}
          agents={props.agents ?? []}
          message={message}
          status={
            streaming && index === messages.length - 1 ? (activity ?? t("chat.thinking")) : null
          }
          onRegenerate={
            !streaming &&
            index === messages.length - 1 &&
            !messages.slice(-2).some((item) => item.approvals?.length)
              ? props.onRegenerate
              : undefined
          }
          // Skills gehören zum Bot, deshalb speichert sie nur, wem er gehört.
          onSaveSkill={
            agent.owned && !streaming && index === messages.length - 1
              ? () => setSavingSkill(true)
              : undefined
          }
          deciding={streaming}
          onDecide={props.onDecide}
        />
      ))}
      <div ref={end} />
      {savingSkill && props.chatId && (
        <SaveSkillDialog
          agent={agent}
          chatId={props.chatId}
          onClose={() => setSavingSkill(false)}
        />
      )}
    </div>
  );
}

type BubbleProps = {
  agent: Agent;
  agents: Agent[];
  message: Message;
  status: string | null;
  onRegenerate?: () => void;
  onSaveSkill?: () => void;
  deciding: boolean;
  onDecide: Props["onDecide"];
};

/**
 * Eine Nachricht. Beim Bot gehören dazu: Fragen an andere Bots, Text, Medien, Freigabe-Karten und
 * die Knöpfe darunter.
 */
function MessageBubble(props: BubbleProps) {
  const { agent, agents, message, status, onRegenerate, onSaveSkill } = props;
  const { t } = useT();
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[min(85%,36rem)] whitespace-pre-wrap rounded-[1.25rem] bg-active px-4 py-2.5 text-[0.9375rem] leading-relaxed">
          {message.content}
        </div>
      </div>
    );
  }
  const consults = message.consults ?? [];
  return (
    <div className="flex pr-4 md:pr-12">
      <div className="min-w-0 flex-1 leading-relaxed">
        {consults.length > 0 && (
          <div className={`space-y-0.5 ${message.content ? "mb-1.5" : ""}`}>
            {consults.map((consult) => (
              <ConsultRow
                key={consult.id}
                consult={consult}
                agent={agents.find((item) => item.id === consult.agent_id)}
              />
            ))}
          </div>
        )}
        {message.content && <Markdown text={message.content} />}
        <MessageMedia agentId={agent.id} items={message.media ?? []} />
        {(message.approvals?.length ?? 0) > 0 && (
          <div className={`space-y-2.5 ${message.content ? "mt-3" : ""}`}>
            {message.approvals?.map((approval) => (
              <ApprovalCard
                key={approval.id}
                approval={approval}
                agentName={agent.name}
                canAlways={agent.owned}
                disabled={props.deciding}
                onDecide={(decision) => props.onDecide(approval.id, decision)}
              />
            ))}
          </div>
        )}
        {status && <Status text={status} />}
        {message.error && (
          <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {message.error}
          </p>
        )}
        {!status && (message.content || onRegenerate) && (
          <div className="mt-2.5 -ml-1.5 flex gap-0.5 text-fg-subtle">
            {message.content && <CopyButton text={message.content} />}
            {onRegenerate && (
              <ActionButton label={t("chat.regenerate")} onClick={onRegenerate}>
                <RefreshIcon />
              </ActionButton>
            )}
            {message.content && !message.error && onSaveSkill && (
              <button
                type="button"
                onClick={onSaveSkill}
                className="flex items-center gap-1.5 rounded-md px-1.5 text-xs hover:bg-hover hover:text-fg"
              >
                <SkillIcon />
                {t("chat.skill.save")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Bilder und Videos einer Antwort. Ein Klick öffnet ein Bild groß. */
export function MessageMedia({ agentId, items }: { agentId: string; items: MediaItem[] }) {
  const { t } = useT();
  const [open, setOpen] = useState<MediaItem | null>(null);
  if (items.length === 0) return null;
  const images = items.filter((item) => item.kind === "image");
  const videos = items.filter((item) => item.kind === "video");
  return (
    <div className="mt-2 space-y-2">
      {images.length > 0 && (
        <div
          className={
            images.length === 1 ? "max-w-md" : "grid max-w-2xl grid-cols-2 gap-2"
          }
        >
          {images.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => setOpen(item)}
              aria-label={t("chat.media.zoom", { name: item.name })}
              className="block w-full overflow-hidden rounded-xl border border-stroke hover:border-stroke-strong"
            >
              <img
                src={api.libraryFileUrl(agentId, item.path)}
                alt={item.name}
                loading="lazy"
                className="aspect-square w-full rounded-xl object-cover"
              />
            </button>
          ))}
        </div>
      )}
      {videos.map((item) => (
        <video
          key={item.path}
          src={api.libraryFileUrl(agentId, item.path)}
          controls
          playsInline
          preload="metadata"
          className="max-w-xl w-full rounded-xl"
        />
      ))}
      {open && (
        <Lightbox agentId={agentId} item={open} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** Ein Bild groß über der ganzen Seite. Escape oder ein Klick daneben schließt es. */
function Lightbox({
  agentId,
  item,
  onClose,
}: {
  agentId: string;
  item: MediaItem;
  onClose: () => void;
}) {
  const src = api.libraryFileUrl(agentId, item.path);
  const { t } = useT();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="fixed inset-0 z-50 flex animate-fade flex-col items-center justify-center gap-4 bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <img
        src={src}
        alt={item.name}
        className="max-h-[80vh] max-w-full animate-rise rounded-xl object-contain shadow-dialog"
        onClick={(event) => event.stopPropagation()}
      />
      <div className="flex gap-2" onClick={(event) => event.stopPropagation()}>
        <a
          href={src}
          download={item.name}
          className="rounded-lg bg-white/10 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-white/20"
        >
          {t("chat.media.download")}
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-white/10 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-white/20"
        >
          {t("chat.close")}
        </button>
      </div>
    </div>
  );
}

/** Kopiert die Antwort und zeigt kurz, dass es geklappt hat. */
function CopyButton({ text }: { text: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <ActionButton
      label={copied ? t("chat.copied") : t("chat.copy")}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
    </ActionButton>
  );
}

/** Kleiner Knopf mit Symbol unter einer Antwort. */
function ActionButton(props: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      aria-label={props.label}
      title={props.label}
      className="rounded-md p-1.5 hover:bg-hover hover:text-fg"
    >
      {props.children}
    </button>
  );
}

/** Startbild eines neuen Chats mit Vorschlägen zum Antippen. */
function EmptyState({ agent, onSuggestion }: Pick<Props, "agent" | "onSuggestion">) {
  return (
    <div className="mx-auto flex h-full w-full max-w-(--chat-width) animate-rise flex-col items-center justify-center gap-7 px-5 text-center">
      <Avatar agent={agent} size="xl" />
      <div>
        <h1 className="text-3xl font-semibold">{agent.name}</h1>
        <p className="mt-2 text-base text-fg-muted">{agent.template.tagline}</p>
      </div>
      <div className="grid w-full gap-2.5 sm:grid-cols-3">
        {agent.template.suggestions.map((text) => (
          <button
            key={text}
            onClick={() => onSuggestion(text)}
            className="flex h-full flex-col justify-start rounded-xl border border-stroke bg-card p-3.5 text-left text-sm leading-snug text-fg-muted hover:border-stroke-strong hover:bg-hover hover:text-fg"
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Zeigt, dass der Bot einen anderen Bot gefragt hat. Aufgeklappt stehen Frage und Antwort da. */
function ConsultRow({ consult, agent }: { consult: Consult; agent?: Agent }) {
  const { t } = useT();
  const running = consult.status === "running";
  const failed = consult.status === "error";
  return (
    <details className="group text-sm text-fg-muted">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md py-0.5 text-sm text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <ConsultAvatar agent={agent} name={consult.name} />
        {running ? (
          <>
            <span>{t("chat.consult.asking", { name: consult.name })}</span>
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
          </>
        ) : (
          <>
            <span className={failed ? "text-danger" : undefined}>
              {t("chat.consult.asked", { name: consult.name })}
            </span>
            <ChevronIcon className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
          </>
        )}
      </summary>
      <div className="mt-1.5 ml-2 space-y-2 border-l border-stroke-strong pb-0.5 pl-3.5">
        <div>
          <p className="text-xs font-medium text-fg-muted">{t("chat.consult.question")}</p>
          <p className="mt-0.5 whitespace-pre-wrap text-fg">{consult.question}</p>
        </div>
        {consult.answer !== undefined && (
          <div>
            <p className="text-xs font-medium text-fg-muted">{t("chat.consult.answer")}</p>
            {failed ? (
              <p className="mt-0.5 whitespace-pre-wrap text-danger">
                {consult.answer}
              </p>
            ) : (
              <div className="mt-0.5">
                <Markdown text={consult.answer} />
              </div>
            )}
          </div>
        )}
      </div>
    </details>
  );
}

/** Gibt es den gefragten Bot nicht mehr, steht sein Anfangsbuchstabe da. */
function ConsultAvatar({ agent, name }: { agent?: Agent; name: string }) {
  if (agent) return <Avatar agent={agent} size="xs" />;
  return (
    <span
      aria-hidden
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-active text-2xs font-semibold text-fg-muted"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Was der Bot gerade tut, z. B. „Liest eine Datei“. */
function Status({ text }: { text: string }) {
  return (
    <p className="mt-1 flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />
      {text} …
    </p>
  );
}
