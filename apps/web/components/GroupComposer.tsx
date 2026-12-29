"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { mentionHandle, type Agent } from "@/lib/api";
import { useDictation } from "@/lib/dictation/useDictation";
import { useDraft } from "@/lib/drafts";
import { useT } from "@/lib/i18n";
import { usePreferences } from "@/lib/preferences";
import { isSendKey } from "@/lib/sendKey";
import { Avatar } from "./Avatar";
import { DictateButton } from "./DictateButton";
import { SendIcon, StopIcon } from "./Icons";

type Props = {
  /** Unter diesem Namen bleibt die angefangene Nachricht liegen. */
  draftKey: string;
  groupTitle: string;
  members: Agent[];
  streaming: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
};

/** Ein angefangenes „@“: wo es im Text steht und was schon dahinter getippt ist. */
type Mention = { start: number; query: string };

// An open @token directly before the caret: start of text or after whitespace / "(".
const MENTION_TOKEN = /(?:^|[\s(])@([^\s@]*)$/;

/** Eingabefeld im Gruppenchat. Nach „@“ erscheint eine Liste der Bots, die man ansprechen kann. */
export function GroupComposer({ draftKey, groupTitle, members, streaming, onSend, onStop }: Props) {
  const { prefs } = usePreferences();
  const { t } = useT();
  const { draft, setText } = useDraft(draftKey);
  const { text } = draft;
  const [mention, setMention] = useState<Mention | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const dictation = useDictation(setText, input);
  // Schließt jemand die Liste mit Escape, bleibt sie für genau dieses „@“ zu.
  const suppressed = useRef<string | null>(null);

  // Sucht im Namen und im @-Kürzel, das statt Leerzeichen Bindestriche hat.
  const matches = useMemo(() => {
    if (!mention) return [];
    const query = mention.query.toLowerCase();
    if (!query) return members;
    return members.filter((agent) => {
      const handle = mentionHandle(agent.name).slice(1).toLowerCase();
      return handle.includes(query) || agent.name.toLowerCase().includes(query);
    });
  }, [mention, members]);

  const open = mention !== null && matches.length > 0;

  useEffect(() => {
    input.current?.focus();
  }, []);

  // Das Feld wächst mit dem Text, bis zu einer festen Höhe.
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    setActive(0);
  }, [mention?.start, mention?.query]);

  // Wird die Liste kürzer, darf die Markierung nicht hinter ihrem Ende stehen.
  useEffect(() => {
    setActive((index) => (matches.length === 0 ? 0 : Math.min(index, matches.length - 1)));
  }, [matches.length]);

  // Prüft nach jeder Eingabe, ob der Cursor gerade hinter einem „@“ steht.
  function detect(box: HTMLTextAreaElement) {
    const caret = box.selectionStart ?? box.value.length;
    const match = MENTION_TOKEN.exec(box.value.slice(0, caret));
    if (!match) {
      setMention(null);
      suppressed.current = null;
      return;
    }
    const query = match[1];
    const start = caret - query.length - 1;
    if (suppressed.current === `${start}:${query}`) {
      setMention(null);
      return;
    }
    setMention((previous) =>
      previous && previous.start === start && previous.query === query
        ? previous
        : { start, query },
    );
  }

  // Ersetzt das Getippte durch das Kürzel des Bots und setzt den Cursor dahinter.
  function insert(agent: Agent) {
    if (!mention) return;
    const box = input.current;
    const caret = box?.selectionStart ?? text.length;
    const before = text.slice(0, mention.start);
    const after = text.slice(caret);
    const inserted = `${mentionHandle(agent.name)} `;
    const next = before + inserted + after;
    const nextCaret = before.length + inserted.length;
    setText(next);
    setMention(null);
    suppressed.current = null;
    requestAnimationFrame(() => {
      const element = input.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(nextCaret, nextCaret);
    });
  }

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;
    onSend(trimmed);
    setText("");
    setMention(null);
    suppressed.current = null;
  }

  // Ist die Liste offen, steuern die Tasten zuerst sie und erst danach das Senden.
  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((index) => (index + 1) % matches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((index) => (index - 1 + matches.length) % matches.length);
        return;
      }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey)) {
        if (!event.nativeEvent.isComposing) {
          event.preventDefault();
          insert(matches[active] ?? matches[0]);
          return;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (mention) suppressed.current = `${mention.start}:${mention.query}`;
        setMention(null);
        return;
      }
    }
    if (isSendKey(event, prefs.sendKey)) {
      event.preventDefault();
      submit();
    }
    if (event.key === "Escape" && streaming) onStop();
  }

  const hint =
    prefs.sendKey === "enter"
      ? t("chat.hint.sendEnter")
      : t("chat.hint.sendCtrlEnter");

  return (
    <div className="mx-auto w-full max-w-(--chat-width) px-5 pb-3">
      <div className="relative">
        {open && (
          <div
            aria-label={t("chat.mention.list")}
            className="absolute bottom-full left-2 z-20 mb-2 w-72 max-w-[calc(100%-1rem)] overflow-hidden rounded-xl border border-stroke bg-raised py-1 shadow-pop animate-pop"
          >
            <p className="px-3 pt-1 pb-1 text-2xs font-medium text-fg-muted">
              {t("chat.mention.title")}
            </p>
            <ul>
              {matches.map((agent, index) => (
                <li key={agent.id}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      insert(agent);
                    }}
                    onMouseEnter={() => setActive(index)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left ${
                      index === active ? "bg-active" : "hover:bg-hover"
                    }`}
                  >
                    <Avatar agent={agent} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{agent.name}</span>
                      <span className="block truncate text-xs text-fg-muted">
                        {agent.template.tagline}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-medium text-accent">
                      {mentionHandle(agent.name)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="rounded-3xl border border-stroke bg-raised p-2 shadow-composer focus-within:border-stroke-strong">
          <textarea
            ref={input}
            value={text}
            onChange={(event) => {
              suppressed.current = null;
              setText(event.target.value);
              detect(event.target);
            }}
            onKeyDown={onKeyDown}
            onSelect={(event) => detect(event.currentTarget)}
            rows={1}
            placeholder={t("chat.placeholderTo", { name: groupTitle })}
            aria-label={t("chat.placeholderTo", { name: groupTitle })}
            className="max-h-60 w-full resize-none bg-transparent px-2.5 pt-2 pb-1.5 text-[0.9375rem] leading-relaxed outline-none placeholder:text-fg-subtle"
          />
          <div className="flex items-center gap-2">
            <span className="hidden px-2.5 text-xs text-fg-subtle sm:block">
              {t("chat.mention.hint")}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <DictateButton status={dictation.status} onClick={() => void dictation.toggle()} />
              {streaming ? (
                <RoundButton label={t("chat.stop")} onClick={onStop}>
                  <StopIcon />
                </RoundButton>
              ) : (
                <RoundButton label={t("chat.send")} onClick={submit} disabled={!text.trim()}>
                  <SendIcon />
                </RoundButton>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="mt-2 text-center text-2xs text-fg-subtle">{dictation.notice ?? hint}</p>
    </div>
  );
}

/** Runder Knopf für Senden und Stoppen. */
function RoundButton(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg hover:opacity-90 active:scale-95 disabled:bg-active disabled:text-fg-subtle"
    >
      {props.children}
    </button>
  );
}
