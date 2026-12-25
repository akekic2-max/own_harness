"use client";

import { useState } from "react";
import { api, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { parseQuestion } from "./question";

/** The bot's question with an answer field; the bot continues right after the answer. */
export function GoalQuestion({
  goal,
  onAnswered,
}: {
  goal: DashboardGoal;
  onAnswered: () => Promise<void>;
}) {
  const { t } = useT();
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!answer.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      await api.answerGoal(goal.agent_id, goal.slug, answer.trim());
      await onAnswered();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void send(event)}
      style={{ backgroundColor: "color-mix(in oklab, var(--tint) 9%, var(--pane))" }}
      className="rounded-3xl px-7 py-6"
    >
      <h2 className="text-sm text-fg-muted">{goal.agent_name} braucht deine Antwort</h2>
      <div className="mt-1 text-lg leading-snug font-semibold">
        <QuestionText text={goal.last_update?.needs_user ?? ""} />
      </div>
      <textarea
        value={answer}
        onChange={(event) => setAnswer(event.target.value)}
        rows={3}
        maxLength={2000}
        placeholder={t("goals.question.placeholder")}
        aria-label={t("goals.question.placeholder")}
        className="mt-4 w-full resize-y rounded-xl border border-stroke bg-field px-3.5 py-2.5 text-sm focus-field"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!answer.trim() || sending} className="btn-primary">
          {sending ? t("goals.question.sending") : t("goals.question.send")}
        </button>
        <span className="text-xs text-fg-muted">{t("goals.question.hint")}</span>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

/** What the bot needs from the user; several points become a list. */
function QuestionText({ text }: { text: string }) {
  const { intro, items, outro } = parseQuestion(text);
  if (items.length === 0) return <p className="whitespace-pre-wrap">{text}</p>;
  return (
    <>
      {intro && <p className="whitespace-pre-wrap">{intro}</p>}
      <ul className="list-disc space-y-1 pl-5 marker:text-warning [p+&]:mt-1.5">
        {items.map((item, index) => (
          <li key={index} className="pl-0.5">
            {item}
          </li>
        ))}
      </ul>
      {outro && <p className="mt-2 whitespace-pre-wrap text-fg-muted">{outro}</p>}
    </>
  );
}
