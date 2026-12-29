"use client";

import { useEffect, useRef, useState } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BotCheckList } from "./GroupBots";
import { CloseIcon } from "./Icons";

type Props = {
  agents: Agent[];
  onClose: () => void;
  onCreate: (title: string, agentIds: string[]) => Promise<unknown>;
};

const primaryButton =
  "btn-primary";
const secondaryButton =
  "btn-secondary";
const fieldInput =
  "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";

const MAX_BOTS = 8;
const MIN_BOTS = 2;
const MAX_TITLE = 80;

/** Neuer Gruppenchat: Bots auswählen und einen Titel vergeben. */
export function NewGroupDialog({ agents, onClose, onCreate }: Props) {
  const { t } = useT();
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [titleEdited, setTitleEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  // Der Titel besteht aus den Namen der Bots, bis die Person selbst einen eingibt.
  function toggle(id: string) {
    const next = selected.includes(id)
      ? selected.filter((value) => value !== id)
      : selected.length >= MAX_BOTS
        ? selected
        : [...selected, id];
    setSelected(next);
    if (!titleEdited) {
      const names = agents.filter((agent) => next.includes(agent.id)).map((agent) => agent.name);
      setTitle(names.join(", ").slice(0, MAX_TITLE));
    }
  }

  const valid = selected.length >= MIN_BOTS && selected.length <= MAX_BOTS && title.trim().length > 0;

  async function create() {
    const trimmed = title.trim();
    if (busy || selected.length < MIN_BOTS || selected.length > MAX_BOTS) return;
    if (!trimmed) {
      setError(t("chat.newGroup.titleRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate(trimmed.slice(0, MAX_TITLE), [...selected]);
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)">
      <button
        type="button"
        aria-label={t("chat.newGroup.closeDialog")}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("chat.newGroup.title")}
        tabIndex={-1}
        className="relative flex max-h-[min(640px,100%)] w-full max-w-lg animate-rise flex-col overflow-hidden rounded-2xl border border-stroke bg-raised shadow-dialog outline-none"
      >
        <header className="flex items-center justify-between gap-3 border-b border-stroke px-5 py-4">
          <h2 className="text-base font-semibold">{t("chat.newGroup.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("chat.close")}
            title={t("chat.close")}
            className="-mr-1.5 flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg"
          >
            <CloseIcon />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <label className="block space-y-1.5">
            <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("chat.newGroup.titleLabel")}</span>
            <input
              value={title}
              onChange={(event) => {
                setTitleEdited(true);
                setTitle(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && valid) {
                  event.preventDefault();
                  void create();
                }
              }}
              maxLength={MAX_TITLE}
              placeholder={t("chat.newGroup.titlePlaceholder")}
              aria-label={t("chat.newGroup.titleAria")}
              className={fieldInput}
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[0.8125rem] font-medium text-fg-muted">{t("chat.newGroup.selectBots")}</span>
              <span className="text-xs text-fg-subtle tabular-nums">
                {t("chat.newGroup.selectedCount", {
                  count: selected.length,
                  min: MIN_BOTS,
                  max: MAX_BOTS,
                })}
              </span>
            </div>
            <BotCheckList
              agents={agents}
              selected={selected}
              onToggle={toggle}
              min={0}
              max={MAX_BOTS}
            />
          </div>

          <p className="rounded-xl bg-card px-3 py-2 text-xs text-fg-muted">
            {t("chat.newGroup.usageHint")}
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-stroke bg-card px-5 py-3">
          <button type="button" onClick={onClose} disabled={busy} className={secondaryButton}>
            {t("chat.cancel")}
          </button>
          <button
            type="button"
            onClick={() => void create()}
            disabled={busy || !valid}
            className={primaryButton}
          >
            {busy ? t("chat.creating") : t("chat.create")}
          </button>
        </footer>
      </div>
    </div>
  );
}
