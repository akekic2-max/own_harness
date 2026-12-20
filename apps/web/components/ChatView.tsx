"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Agent, type MediaItem, type Message } from "@/lib/api";
import { Avatar } from "./Avatar";
import { CheckIcon, CopyIcon, RefreshIcon } from "./Icons";
import { Markdown } from "./Markdown";

type Props = {
  agent: Agent;
  messages: Message[];
  activity: string | null;
  streaming: boolean;
  onSuggestion: (text: string) => void;
  onRegenerate: () => void;
};

export function ChatView(props: Props) {
  const { agent, messages, activity, streaming, onSuggestion } = props;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages, activity]);

  if (messages.length === 0) {
    return <EmptyState agent={agent} onSuggestion={onSuggestion} />;
  }
  return (
    <div className="mx-auto w-full max-w-(--chat-width) space-y-10 px-4 py-8">
      {messages.map((message, index) => (
        <MessageBubble
          key={index}
          agent={agent}
          message={message}
          status={streaming && index === messages.length - 1 ? (activity ?? "Denkt nach") : null}
          onRegenerate={
            !streaming && index === messages.length - 1 ? props.onRegenerate : undefined
          }
        />
      ))}
      <div ref={end} />
    </div>
  );
}

type BubbleProps = {
  agent: Agent;
  message: Message;
  status: string | null;
  onRegenerate?: () => void;
};

function MessageBubble({ agent, message, status, onRegenerate }: BubbleProps) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[min(85%,36rem)] whitespace-pre-wrap rounded-2xl bg-card px-4 py-2.5 leading-relaxed">
          {message.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex pr-4 md:pr-12">
      <div className="min-w-0 flex-1 leading-relaxed">
        {message.content && <Markdown text={message.content} />}
        <MessageMedia agent={agent} items={message.media ?? []} />
        {status && <Status text={status} />}
        {message.error && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
            {message.error}
          </p>
        )}
        {!status && (message.content || onRegenerate) && (
          <div className="mt-2 flex gap-1 text-fg-muted">
            {message.content && <CopyButton text={message.content} />}
            {onRegenerate && (
              <ActionButton label="Neu erzeugen" onClick={onRegenerate}>
                <RefreshIcon />
              </ActionButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageMedia({ agent, items }: { agent: Agent; items: MediaItem[] }) {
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
              aria-label={`${item.name} vergrößern`}
              className="block w-full overflow-hidden rounded-xl border border-stroke"
            >
              <img
                src={api.libraryFileUrl(agent.id, item.path)}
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
          src={api.libraryFileUrl(agent.id, item.path)}
          controls
          playsInline
          preload="metadata"
          className="max-w-xl w-full rounded-xl"
        />
      ))}
      {open && (
        <Lightbox agentId={agent.id} item={open} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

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
      className="fixed inset-0 bg-black/80 z-50 flex flex-col items-center justify-center gap-4 p-4"
      onClick={onClose}
    >
      <img
        src={src}
        alt={item.name}
        className="max-h-[80vh] max-w-full rounded-xl object-contain"
        onClick={(event) => event.stopPropagation()}
      />
      <div className="flex gap-2" onClick={(event) => event.stopPropagation()}>
        <a
          href={src}
          download={item.name}
          className="rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm text-fg hover:bg-hover"
        >
          Herunterladen
        </a>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm text-fg hover:bg-hover"
        >
          Schließen
        </button>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <ActionButton
      label={copied ? "Kopiert" : "Kopieren"}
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

function EmptyState({ agent, onSuggestion }: Pick<Props, "agent" | "onSuggestion">) {
  return (
    <div className="mx-auto flex h-full w-full max-w-(--chat-width) flex-col items-center justify-center gap-6 px-4 text-center">
      <Avatar agent={agent} size="lg" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{agent.name}</h1>
        <p className="mt-1 text-fg-muted">{agent.template.tagline}</p>
      </div>
      <div className="grid w-full gap-2 sm:grid-cols-3">
        {agent.template.suggestions.map((text) => (
          <button
            key={text}
            onClick={() => onSuggestion(text)}
            className="rounded-xl border border-stroke p-3 text-left text-sm text-fg hover:bg-hover"
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Status({ text }: { text: string }) {
  return (
    <p className="mt-1 flex items-center gap-2 text-sm text-fg-muted" aria-live="polite">
      <span className="h-2 w-2 animate-pulse rounded-full bg-fg-muted" />
      {text} …
    </p>
  );
}
