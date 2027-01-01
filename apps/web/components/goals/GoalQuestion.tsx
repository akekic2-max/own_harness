"use client";

import { useState } from "react";
import { api, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { usePreferences } from "@/lib/preferences";
import { isSendKey } from "@/lib/sendKey";
import { Avatar } from "../Avatar";
import { questionCard } from "../ui";
import { actingBot } from "./groups";
import { parseQuestion } from "./question";

/** Die Frage des Bots mit einem Feld für die Antwort. Danach macht er sofort weiter. */
export function GoalQuestion({
  goal,
  onAnswered,
  onOpen,
}: {
  goal: DashboardGoal;
  onAnswered: () => Promise<void>;
  /** In der Übersicht führt die Zeile über der Frage zum Ziel. */
  onOpen?: () => void;
}) {
  const { t } = useT();
  const { prefs } = usePreferences();
  const [answer, setAnswer] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agent = actingBot(goal);

  async function send() {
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
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      className={questionCard}
    >
      {agent && <Avatar agent={agent} size={84} />}
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button type="button" onClick={onOpen} className="text-left hover:underline">
            {t("goals.question.about", { name: goal.agent_name, title: goal.title })}
          </button>
        ) : (
          <p>{t("goals.question.title", { name: goal.agent_name })}</p>
        )}
        <div className="mt-0.5 mb-3.5 max-w-170 text-question font-semibold">
          <QuestionText text={goal.last_update?.needs_user ?? ""} />
        </div>
        {/* Das Feld wächst mit der Antwort. Welche Taste sendet, gilt wie im Chat. */}
        <div className="flex items-end gap-2 rounded-3xl bg-field py-1.25 pr-1.25 pl-5">
          <textarea
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            onKeyDown={(event) => {
              if (!isSendKey(event, prefs.sendKey)) return;
              event.preventDefault();
              void send();
            }}
            rows={1}
            maxLength={2000}
            placeholder={t("goals.question.placeholder")}
            aria-label={t("goals.question.placeholder")}
            title={t("goals.question.hint")}
            className="field-sizing-content max-h-60 min-w-0 flex-1 resize-none bg-transparent py-1.75 text-md outline-none placeholder:text-fg-muted"
          />
          <button type="submit" disabled={!answer.trim() || sending} className="btn-primary px-6! disabled:opacity-100!">
            {sending ? t("goals.question.sending") : t("goals.question.send")}
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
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
      <ul className="list-disc space-y-1 pl-5 text-lg marker:text-fg-muted [p+&]:mt-1.5">
        {items.map((item, index) => (
          <li key={index} className="pl-0.5">
            {item}
          </li>
        ))}
      </ul>
      {outro && <p className="mt-2 text-lg whitespace-pre-wrap text-fg-muted">{outro}</p>}
    </>
  );
}
