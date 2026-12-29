"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Agent, type SkillDraft } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import { Field } from "./goals/GoalForm";
import { StatusLine } from "./goals/StatusLine";

const EMPTY: SkillDraft = { title: "", description: "", steps: "" };
const field = "w-full rounded-lg border border-stroke bg-field px-3 py-2 text-sm focus-field";

/** Turn a chat into a skill: the AI drafts it, the person checks it, then the bot has it. */
export function SaveSkillDialog({
  agent,
  chatId,
  onClose,
}: {
  agent: Agent;
  chatId: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const [skill, setSkill] = useState<SkillDraft | null>(null);
  const [draftFailed, setDraftFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const dialog = useRef<HTMLFormElement>(null);

  // Fällt die KI aus, bleiben die Felder leer und lassen sich von Hand ausfüllen.
  useEffect(() => {
    let active = true;
    api
      .draftSkill(chatId)
      .then((draft) => active && setSkill(draft))
      .catch((failure: Error) => {
        if (!active) return;
        setError(failure.message);
        setDraftFailed(true);
        setSkill(EMPTY);
      });
    return () => {
      active = false;
    };
  }, [chatId]);

  // Escape schließt den Dialog, ohne zu speichern.
  useEffect(() => {
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!skill || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.addSkill(agent.id, skill);
      setSaved(true);
    } catch (failure) {
      setError((failure as Error).message);
      setDraftFailed(false);
    } finally {
      setSaving(false);
    }
  }

  const change = (patch: Partial<SkillDraft>) =>
    setSkill((current) => ({ ...(current ?? EMPTY), ...patch }));
  const complete = skill !== null && Object.values(skill).every((value) => value.trim() !== "");

  // Direkt an der Seite, sonst läge das Eingabefeld des Chats über dem Dialog.
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-center justify-center scrim animate-fade p-4 app-window:pt-(--titlebar-height)">
      <form
        ref={dialog}
        onSubmit={(event) => void save(event)}
        role="dialog"
        aria-modal="true"
        aria-label={t("chat.skill.save")}
        tabIndex={-1}
        className="relative flex max-h-full w-full max-w-xl animate-rise flex-col overflow-hidden rounded-2xl border border-stroke bg-raised shadow-dialog outline-none"
      >
        <header className="flex items-center justify-between gap-3 border-b border-stroke px-5 py-4">
          <h2 className="text-base font-semibold">{t("chat.skill.save")}</h2>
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
          {saved ? (
            <div role="status" className="space-y-1.5 text-sm">
              <p className="font-medium">{t("chat.skill.saved", { name: agent.name })}</p>
              <p className="text-fg-muted">{t("chat.skill.where")}</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-fg-muted">{t("chat.skill.hint", { name: agent.name })}</p>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error} {draftFailed && t("chat.skill.manual")}
                </p>
              )}
              {!skill ? (
                <StatusLine text={t("chat.skill.drafting")} />
              ) : (
                <>
                  <Field label={t("chat.skill.title")}>
                    <input
                      value={skill.title}
                      onChange={(event) => change({ title: event.target.value })}
                      maxLength={80}
                      className={field}
                    />
                  </Field>
                  <Field label={t("chat.skill.description")}>
                    <textarea
                      value={skill.description}
                      onChange={(event) => change({ description: event.target.value })}
                      rows={3}
                      maxLength={1000}
                      className={`${field} resize-y`}
                    />
                  </Field>
                  <Field label={t("chat.skill.steps")}>
                    <textarea
                      value={skill.steps}
                      onChange={(event) => change({ steps: event.target.value })}
                      rows={11}
                      maxLength={20000}
                      className={`${field} resize-y`}
                    />
                  </Field>
                </>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-stroke bg-card px-5 py-3">
          <button type="button" onClick={onClose} className="btn-secondary">
            {saved ? t("chat.close") : t("chat.cancel")}
          </button>
          {!saved && (
            <button type="submit" disabled={!complete || saving} className="btn-primary">
              {saving ? t("chat.saving") : t("chat.save")}
            </button>
          )}
        </footer>
      </form>
    </div>,
    document.body,
  );
}
