"use client";

import { useState } from "react";
import { api, type Agent, type GoalAssistAnswer, type GoalDraft } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Field, GoalForm } from "./GoalForm";
import { StatusLine } from "./StatusLine";

const field = "w-full rounded-lg border border-transparent bg-field px-3 py-2 text-sm focus-field";

/** Create a goal: one sentence, follow-up questions if needed, then check and save the draft. */
export function NewGoal({
  agents,
  onCreated,
  onCancel,
}: {
  agents: Agent[];
  onCreated: (slug: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const { is_admin: isAdmin } = useMe();
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [sentence, setSentence] = useState("");
  const [answers, setAnswers] = useState<GoalAssistAnswer[]>([]);
  const [draft, setDraft] = useState<GoalDraft | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Die KI stellt entweder Rückfragen oder liefert den fertigen Entwurf.
  async function next(event: React.FormEvent) {
    event.preventDefault();
    if (!sentence.trim() || !agentId || working) return;
    setWorking(true);
    setError(null);
    try {
      const result = await api.assistGoal(agentId, {
        title: sentence.trim(),
        desired_outcome: "",
        answers,
      });
      if (result.draft) setDraft(result.draft);
      else if (result.questions.length > 0)
        setAnswers(result.questions.map((question) => ({ question, answer: "" })));
      else setError(t("goals.new.failed"));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setWorking(false);
    }
  }

  if (draft) {
    return (
      <section>
        <h1 className="mb-5 text-2xl leading-tight font-semibold">{t("goals.new.review")}</h1>
        <GoalForm
          initial={draft}
          // Ein Mitglied schlägt vor, gestartet wird es von einem Admin.
          saveLabel={isAdmin ? undefined : t("goals.new.propose")}
          onCancel={onCancel}
          onSave={async (values) => {
            const created = await api.addGoal(agentId, values);
            await onCreated(created.slug);
          }}
        />
      </section>
    );
  }

  const asking = answers.length > 0;
  return (
    <form onSubmit={(event) => void next(event)} className="space-y-4">
      <h1 className="text-2xl leading-tight font-semibold">
        {asking ? t("goals.new.questions") : t("goals.new.prompt")}
      </h1>
      {asking ? (
        answers.map((item, index) => (
          <Field key={item.question} label={item.question}>
            <input
              value={item.answer}
              onChange={(event) =>
                setAnswers((list) =>
                  list.map((entry, position) =>
                    position === index ? { ...entry, answer: event.target.value } : entry,
                  ),
                )
              }
              maxLength={1000}
              disabled={working}
              placeholder={t("goals.new.answerPlaceholder")}
              className={field}
            />
          </Field>
        ))
      ) : (
        <>
          <textarea
            autoFocus
            value={sentence}
            onChange={(event) => setSentence(event.target.value)}
            rows={3}
            maxLength={500}
            disabled={working}
            placeholder={t("goals.new.placeholder")}
            aria-label={t("goals.new.prompt")}
            className={`${field} resize-y`}
          />
          {agents.length > 1 && (
            <Field label={t("goals.new.bot")}>
              <select
                value={agentId}
                onChange={(event) => setAgentId(event.target.value)}
                disabled={working}
                className={field}
              >
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!sentence.trim() || working} className="btn-primary">
          {t("goals.new.next")}
        </button>
        <button type="button" onClick={onCancel} className="btn-secondary">
          {t("goals.form.cancel")}
        </button>
        {working && <StatusLine text={t("goals.new.working")} />}
      </div>
      {/* Fällt die KI aus, lässt sich das Ziel trotzdem anlegen. */}
      {error && (
        <div role="alert" className="text-sm text-danger">
          <p>{error}</p>
          <button
            type="button"
            onClick={() =>
              setDraft({
                title: sentence.trim().slice(0, 120),
                desired_outcome: sentence.trim(),
                next_step: "",
              })
            }
            className="mt-1 font-medium text-fg-muted hover:text-fg"
          >
            {t("goals.new.manual")}
          </button>
        </div>
      )}
    </form>
  );
}
