"use client";

import { Fragment, useEffect, useRef, useState } from "react";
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
import { ApprovalTile } from "./ApprovalTile";
import { ChatTime } from "./ChatTime";
import { Avatar } from "./Avatar";
import { CheckIcon, CopyIcon, RefreshIcon, SkillIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { SaveSkillDialog } from "./SaveSkillDialog";

type Props = {
  agent: Agent;
  agents?: Agent[];
  chatId: string | null;
  messages: Message[];
  loading: boolean;
  activity: string | null;
  streaming: boolean;
  onRegenerate: () => void;
  onDecide: (approvalId: string, decision: ApprovalDecision) => void;
  preview: Preview;
};

/** Die Vorschau rechts. Ohne sie, etwa auf dem Handy, steht jede Freigabe ganz im Chat. */
type Preview = {
  /** Die Freigaben, die sich rechts ansehen lassen. */
  ids: string[];
  openId: string | null;
  onOpen: (approvalId: string) => void;
};

/** Der Verlauf eines Chats. Ein leerer Chat zeigt nur den Bot. */
export function ChatView(props: Props) {
  const { agent, messages, activity, streaming } = props;
  const { t } = useT();
  const [savingSkill, setSavingSkill] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Bei neuem Text immer ans Ende rollen.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, activity]);

  // Beim Wechsel in einen anderen Tab blitzt sonst kurz das Startbild auf.
  if (props.loading) return null;
  if (messages.length === 0) {
    return <EmptyState agent={agent} />;
  }
  return (
    <div className={chatColumn}>
      {messages.map((message, index) => (
        <Fragment key={index}>
          <ChatTime at={message.created_at} previous={messages[index - 1]?.created_at} />
        <MessageBubble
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
          preview={props.preview}
        />
        </Fragment>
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

// Eigene Nachrichten stehen dunkel rechts, Antworten grau links.
export const ownBubble =
  "my-2.5 rounded-2xl bg-own px-4 py-2.5 text-md break-words whitespace-pre-wrap text-own-fg";
// Was in einer Antwort grau ist, wird hell.
export const botBubble = "w-fit min-w-0 rounded-2xl surface px-4 py-2.5";

// Ab hier ist eine Nachricht lang, zusammen mit jeder, die Listen oder Tabellen enthält.
const SHORT_TEXT = 200;

/** Wie breit eine Blase werden darf: kurze Sätze bleiben schmal, langer Text bekommt Platz zum Lesen. */
export const bubbleWidth = (text: string) =>
  text.length <= SHORT_TEXT && !text.includes("\n") ? "max-w-[min(85%,21.875rem)]" : "max-w-[85%]";

// Die Spalte mit den Nachrichten. Wenige Nachrichten stehen unten beim Eingabefeld, wo man gerade schreibt.
export const chatColumn =
  "mx-auto flex min-h-full w-full max-w-(--chat-width) flex-col justify-end gap-2.5 px-5 pt-5 pb-2.75";

type BubbleProps = {
  agent: Agent;
  agents: Agent[];
  message: Message;
  status: string | null;
  onRegenerate?: () => void;
  onSaveSkill?: () => void;
  deciding: boolean;
  onDecide: Props["onDecide"];
  preview: Preview;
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
        <div className={`${ownBubble} ${bubbleWidth(message.content)}`}>
          {message.content}
        </div>
      </div>
    );
  }
  const answering = status !== null;
  const consults = message.consults ?? [];
  const finished = consults.filter((consult) => consult.status !== "running");
  // Bricht die Antwort mittendrin ab, schreibt er auch mit dem anderen Bot nicht mehr.
  const running = answering ? consults.filter((consult) => consult.status === "running") : [];
  return (
    <div className="flex">
      <div className="min-w-0 flex-1">
        {finished.length > 0 && (
          <div className={message.content ? "mb-1.5" : ""}>
            <ConsultRows consults={finished} agents={agents} />
          </div>
        )}
        {(message.content || onRegenerate) && (
          <div className="group flex flex-col md:flex-row md:items-end md:gap-1">
            {message.content && (
              <div className={`${botBubble} ${bubbleWidth(message.content)}`}>
                <Markdown text={message.content} />
              </div>
            )}
            {/* Am Computer erscheinen die Knöpfe erst neben der Nachricht, über der die Maus steht. */}
            {!status && (
              <div className="flex shrink-0 gap-0.5 text-fg-subtle transition-opacity max-md:mt-1 max-md:ml-2 md:pointer-fine:opacity-0 md:pointer-fine:group-hover:opacity-100 md:pointer-fine:focus-within:opacity-100">
                {message.content && <CopyButton text={message.content} />}
                {onRegenerate && (
                  <ActionButton label={t("chat.regenerate")} onClick={onRegenerate}>
                    <RefreshIcon />
                  </ActionButton>
                )}
                {message.content && !message.error && onSaveSkill && (
                  <ActionButton label={t("chat.skill.save")} onClick={onSaveSkill}>
                    <SkillIcon />
                  </ActionButton>
                )}
              </div>
            )}
          </div>
        )}
        <MessageMedia agentId={agent.id} items={message.media ?? []} />
        {(message.approvals?.length ?? 0) > 0 && (
          <div className={`space-y-2.5 ${message.content ? "mt-2.5" : ""}`}>
            {message.approvals?.map((approval) =>
              props.preview.ids.includes(approval.id) ? (
                <ApprovalTile
                  key={approval.id}
                  approval={approval}
                  open={props.preview.openId === approval.id}
                  onOpen={() => props.preview.onOpen(approval.id)}
                />
              ) : (
                <ApprovalCard
                  key={approval.id}
                  approval={approval}
                  agentName={agent.name}
                  canAlways={agent.owned}
                  disabled={props.deciding}
                  onDecide={(decision) => props.onDecide(approval.id, decision)}
                />
              ),
            )}
          </div>
        )}
        {/* Der laufende Hinweis steht unten statt „Denkt nach“, denn dorthin rollt der Chat. */}
        <ConsultRows consults={running} agents={agents} />
        {answering && running.length === 0 && <Status text={status} />}
        {message.error && (
          <p className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
            {message.error}
          </p>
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
            images.length === 1 ? "max-w-[20.625rem]" : "grid max-w-2xl grid-cols-2 gap-2"
          }
        >
          {images.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => setOpen(item)}
              aria-label={t("chat.media.zoom", { name: item.name })}
              className="block w-full overflow-hidden rounded-2xl hover:opacity-90"
            >
              <img
                src={api.libraryFileUrl(agentId, item.path)}
                alt={item.name}
                loading="lazy"
                className={`w-full object-cover ${images.length === 1 ? "max-h-90" : "aspect-square"}`}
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
  // Ein Klick daneben schließt das Bild, auch ganz oben. Dort ließe sich sonst das Fenster ziehen.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      className="fixed inset-0 z-50 flex animate-fade flex-col items-center justify-center gap-4 bg-black/80 p-4 backdrop-blur-sm [app-region:no-drag]"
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
          className="rounded-full bg-white/10 px-4.5 py-2 text-sm font-medium text-white hover:bg-white/20"
        >
          {t("chat.media.download")}
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-white/10 px-4.5 py-2 text-sm font-medium text-white hover:bg-white/20"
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

/** Startbild eines neuen Chats: Figur, Name und Kurzbeschreibung des Bots. */
function EmptyState({ agent }: Pick<Props, "agent">) {
  return (
    <div className="mx-auto flex h-full w-full max-w-(--chat-width) animate-rise flex-col items-center justify-center gap-3.5 px-5 pt-4.5 pb-9 text-center">
      <Avatar agent={agent} size={96} />
      <div>
        <h1 className="text-3xl font-bold">{agent.name}</h1>
        <p className="mt-1.5 text-lg leading-[1.4]">{agent.template.tagline}</p>
      </div>
    </div>
  );
}

/** Die Hinweise auf andere Bots, einer pro Zeile. */
function ConsultRows({ consults, agents }: { consults: Consult[]; agents: Agent[] }) {
  return consults.map((consult) => (
    <ConsultRow
      key={consult.id}
      consult={consult}
      agent={agents.find((item) => item.id === consult.agent_id)}
    />
  ));
}

/** Kleiner Hinweis, dass der Bot mit einem anderen Bot schreibt oder geschrieben hat. */
function ConsultRow({ consult, agent }: { consult: Consult; agent?: Agent }) {
  const { t } = useT();
  return (
    <p className="flex items-center gap-1.5 py-0.5 text-sm text-fg-muted" aria-live="polite">
      <ConsultAvatar agent={agent} name={consult.name} />
      <span>{t(`chat.consult.${consult.status}`, { name: consult.name })}</span>
      {consult.status === "running" && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
      )}
    </p>
  );
}

/** Gibt es den gefragten Bot nicht mehr, steht sein Anfangsbuchstabe da. */
function ConsultAvatar({ agent, name }: { agent?: Agent; name: string }) {
  if (agent) return <Avatar agent={agent} size={20} />;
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
