import { useState } from "react";
import type { GoalDraft } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Field } from "../goals/GoalForm";
import { ChevronIcon, PlusIcon } from "../Icons";
import { SectionHead } from "../knowledge/ListSection";

export const MAX_GOALS = 5;
const field = "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";
const quiet =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg";

/** Ziele des Entwurfs als ruhige Liste. Zum Ändern klappt man eines auf. */
export function GoalDrafts({
  goals,
  onChange,
}: {
  goals: GoalDraft[];
  onChange: (goals: GoalDraft[]) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState<number | null>(null);
  const patch = (index: number, values: Partial<GoalDraft>) =>
    onChange(goals.map((goal, i) => (i === index ? { ...goal, ...values } : goal)));

  return (
    <section>
      <SectionHead
        title={t("agent.new.goals")}
        count={goals.length}
        hint={goals.length === 0 ? t("agent.new.goalsEmpty", { max: MAX_GOALS }) : undefined}
        action={
          goals.length < MAX_GOALS && (
            <button
              type="button"
              className={quiet}
              onClick={() => {
                onChange([...goals, { title: "", desired_outcome: "", next_step: "" }]);
                setOpen(goals.length);
              }}
            >
              <PlusIcon className="h-4 w-4" />
              {t("agent.goals.add")}
            </button>
          )
        }
      />
      <ul className="mt-1 divide-y divide-stroke">
        {goals.map((goal, index) => (
          <li key={index}>
            <button
              type="button"
              aria-expanded={open === index}
              onClick={() => setOpen(open === index ? null : index)}
              className="group -mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-4 text-left hover:bg-hover"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold">
                  {goal.title || t("agent.new.goalNumber", { n: index + 1 })}
                </span>
                {open !== index && (
                  <span className="mt-0.5 line-clamp-2 text-sm text-fg-muted">
                    {goal.desired_outcome}
                  </span>
                )}
              </span>
              <ChevronIcon
                className={`h-4 w-4 shrink-0 text-fg-subtle transition-transform ${open === index ? "rotate-180" : ""}`}
              />
            </button>
            {open === index && (
              <div className="space-y-4 pb-5">
                <Field label={t("goals.form.title")}>
                  <input
                    value={goal.title}
                    onChange={(event) => patch(index, { title: event.target.value })}
                    maxLength={120}
                    className={field}
                  />
                </Field>
                <Field label={t("goals.detail.outcome")}>
                  <textarea
                    value={goal.desired_outcome}
                    onChange={(event) => patch(index, { desired_outcome: event.target.value })}
                    rows={3}
                    maxLength={1000}
                    className={`${field} resize-y`}
                  />
                </Field>
                <Field label={t("goals.detail.next")}>
                  <textarea
                    value={goal.next_step}
                    onChange={(event) => patch(index, { next_step: event.target.value })}
                    rows={2}
                    maxLength={500}
                    className={`${field} resize-y`}
                  />
                </Field>
                <button
                  type="button"
                  className={`${quiet} -ml-2.5 hover:text-danger!`}
                  onClick={() => {
                    onChange(goals.filter((_, i) => i !== index));
                    setOpen(null);
                  }}
                >
                  {t("agent.new.removeGoal")}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
