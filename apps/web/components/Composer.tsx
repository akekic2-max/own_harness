"use client";

import { useEffect, useRef, useState } from "react";
import { SendIcon, StopIcon } from "./Icons";

type Props = {
  agentName: string;
  streaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
};

export function Composer({ agentName, streaming, onSend, onStop }: Props) {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    input.current?.focus();
  }, [agentName]);

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;
    onSend(trimmed);
    setText("");
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
    if (event.key === "Escape" && streaming) onStop();
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <div className="flex items-end gap-2 rounded-3xl border border-neutral-200 bg-white p-2 pl-4 shadow-sm focus-within:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:focus-within:border-neutral-600">
        <textarea
          ref={input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={`Nachricht an ${agentName}`}
          aria-label={`Nachricht an ${agentName}`}
          className="max-h-60 flex-1 resize-none bg-transparent py-2 outline-none placeholder:text-neutral-400"
        />
        {streaming ? (
          <RoundButton label="Antwort stoppen" onClick={onStop}>
            <StopIcon />
          </RoundButton>
        ) : (
          <RoundButton label="Senden" onClick={submit} disabled={!text.trim()}>
            <SendIcon />
          </RoundButton>
        )}
      </div>
      <p className="mt-2 text-center text-xs text-neutral-400">
        Enter zum Senden, Umschalt + Enter für eine neue Zeile
      </p>
    </div>
  );
}

function RoundButton(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white disabled:bg-neutral-300 dark:bg-white dark:text-neutral-900 dark:disabled:bg-neutral-700"
    >
      {props.children}
    </button>
  );
}
