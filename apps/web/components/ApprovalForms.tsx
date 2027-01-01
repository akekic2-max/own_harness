"use client";

import { useState, type ReactNode } from "react";
import type { Approval } from "@/lib/api";
import { isValidEdit } from "@/lib/approvals";
import { useT } from "@/lib/i18n";

const textField =
  "w-full resize-y rounded-lg border border-transparent bg-field px-3 py-2 text-sm focus-field";

/** Change the details of a paused action; only what really changed is sent. */
export function EditForm({
  approval,
  agentName,
  disabled,
  onSubmit,
  onCancel,
}: {
  approval: Approval;
  agentName: string;
  disabled: boolean;
  onSubmit: (args: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [values, setValues] = useState(() => approval.args.map((arg) => arg.value));
  const changed = approval.args.flatMap((arg, index) =>
    values[index] === arg.value ? [] : [{ arg, text: values[index] }],
  );
  const invalid = changed.find(({ arg, text }) => !isValidEdit(arg, text));
  return (
    <AnswerForm
      submitLabel={t("chat.approval.editSubmit")}
      hint={t("chat.approval.editHint", { name: agentName })}
      error={invalid && t("chat.approval.editInvalid", { field: invalid.arg.name })}
      disabled={disabled || changed.length === 0 || Boolean(invalid)}
      onSubmit={() => onSubmit(Object.fromEntries(changed.map(({ arg, text }) => [arg.name, text])))}
      onCancel={onCancel}
    >
      {approval.args.map((arg, index) => (
        <label key={arg.name} className="block">
          <span className="text-xs font-medium text-fg-muted">{arg.name}</span>
          <textarea
            autoFocus={index === 0}
            value={values[index]}
            rows={Math.min(12, arg.value.split("\n").length + Math.floor(arg.value.length / 90))}
            onChange={(event) =>
              setValues((all) => all.map((value, i) => (i === index ? event.target.value : value)))
            }
            className={`mt-1 ${textField}`}
          />
        </label>
      ))}
    </AnswerForm>
  );
}

/** Tell the bot something instead of running its action. */
export function RespondForm({
  agentName,
  hint,
  disabled,
  onSubmit,
  onCancel,
}: {
  agentName: string;
  /** What happens with the answer; without it, the text for app actions. */
  hint?: string;
  disabled: boolean;
  onSubmit: (message: string) => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [message, setMessage] = useState("");
  return (
    <AnswerForm
      submitLabel={t("chat.approval.respondSubmit")}
      hint={hint ?? t("chat.approval.respondHint", { name: agentName })}
      disabled={disabled || !message.trim()}
      onSubmit={() => onSubmit(message.trim())}
      onCancel={onCancel}
    >
      <label className="block">
        <span className="text-xs font-medium text-fg-muted">
          {t("chat.approval.respondLabel", { name: agentName })}
        </span>
        <textarea
          autoFocus
          value={message}
          rows={3}
          maxLength={20_000}
          onChange={(event) => setMessage(event.target.value)}
          className={`mt-1 ${textField}`}
        />
      </label>
    </AnswerForm>
  );
}

/** Gemeinsamer Rahmen für „Bearbeiten“ und „Antworten“: Absenden, Abbrechen und Fehler. */
function AnswerForm(props: {
  submitLabel: string;
  hint: string;
  error?: string;
  disabled: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape beendet nur das Bearbeiten. Sonst ginge das Fenster samt Eingabe zu.
        event.stopPropagation();
        props.onCancel();
      }}
      className="mt-3 space-y-3"
    >
      {props.children}
      {props.error && (
        <p role="alert" className="text-sm text-danger">
          {props.error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={props.disabled} className="btn-primary">
          {props.submitLabel}
        </button>
        <button type="button" onClick={props.onCancel} className="btn-secondary">
          {t("chat.approval.cancel")}
        </button>
      </div>
      <p className="text-xs text-fg-subtle">{props.hint}</p>
    </form>
  );
}
