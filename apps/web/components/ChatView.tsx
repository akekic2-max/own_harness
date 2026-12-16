"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent, Message } from "@/lib/api";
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
    <div className="mx-auto w-full max-w-(--chat-width) space-y-6 px-4 py-8">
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
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-neutral-100 px-4 py-2.5 dark:bg-neutral-800">
          {message.content}
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      <Avatar agent={agent} />
      <div className="min-w-0 flex-1 pt-1">
        {message.content && <Markdown text={message.content} />}
        {status && <Status text={status} />}
        {message.error && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
            {message.error}
          </p>
        )}
        {!status && (message.content || onRegenerate) && (
          <div className="mt-2 flex gap-1 text-neutral-500">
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
      className="rounded-md p-1.5 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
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
        <p className="mt-1 text-neutral-500">{agent.template.tagline}</p>
      </div>
      <div className="grid w-full gap-2 sm:grid-cols-3">
        {agent.template.suggestions.map((text) => (
          <button
            key={text}
            onClick={() => onSuggestion(text)}
            className="rounded-xl border border-neutral-200 p-3 text-left text-sm text-neutral-700 hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-900"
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
    <p className="mt-1 flex items-center gap-2 text-sm text-neutral-500" aria-live="polite">
      <span className="h-2 w-2 animate-pulse rounded-full bg-neutral-400" />
      {text} …
    </p>
  );
}
