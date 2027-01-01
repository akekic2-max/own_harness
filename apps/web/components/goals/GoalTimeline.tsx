"use client";

import { useEffect, useState } from "react";
import { api, type DashboardGoal, type GoalUpdate } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatDay, formatMoment } from "@/lib/dates";

const FIRST_STEPS = 4;

/** What the bot did for this goal so far, newest first, down to the day the goal was created. */
export function GoalTimeline({ goal }: { goal: DashboardGoal }) {
  const { t, locale } = useT();
  const [updates, setUpdates] = useState<GoalUpdate[]>(goal.last_update ? [goal.last_update] : []);
  const [all, setAll] = useState(false);

  // Der letzte Schritt ist schon da. Schlägt das Nachladen fehl, bleibt wenigstens er stehen.
  // Neu geladen wird nach jedem neuen Schritt, bei neuem Status und sobald eine Frage beantwortet ist.
  const latestId = goal.last_update?.id;
  const latestAnswer = goal.last_update?.answer;
  useEffect(() => {
    let active = true;
    api
      .goalUpdates(goal.slug)
      .then((list) => active && setUpdates(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [goal.slug, goal.status, latestId, latestAnswer]);

  // Bei mehreren Bots gehört zu jedem Schritt, wer ihn getan hat.
  const several = goal.team.length > 1;
  const steps = updates.filter((update) => update.done);
  // Für einen einzigen weiteren Schritt lohnt sich kein Knopf.
  const shown = all || steps.length <= FIRST_STEPS + 1 ? steps : steps.slice(0, FIRST_STEPS);
  const hidden = steps.length - shown.length;
  return (
    <ol>
      {shown.map((update) => (
        <Step
          key={update.id}
          when={formatMoment(update.created_at, locale)}
          who={several ? update.agent_name : undefined}
        >
          <p className="whitespace-pre-wrap">{update.done}</p>
          {update.answer && (
            <p>{t(several ? "goals.timeline.answerTeam" : "goals.timeline.answer", { text: update.answer })}</p>
          )}
        </Step>
      ))}
      {hidden > 0 && (
        <Step>
          <button type="button" onClick={() => setAll(true)} className="font-medium text-accent hover:underline">
            {t("goals.timeline.more", { count: String(hidden) })}
          </button>
        </Step>
      )}
      <Step when={formatDay(goal.created, locale)}>{t("goals.timeline.created")}</Step>
    </ol>
  );
}

/** Ein Schritt: links wann und von wem, rechts was. */
function Step({ when, who, children }: { when?: string; who?: string; children: React.ReactNode }) {
  return (
    <li className="grid py-2.25 text-md sm:grid-cols-[8.125rem_1fr]">
      <span className="text-fg-muted">
        {when}
        {who && <span className="block text-sm max-sm:ml-2 max-sm:inline">{who}</span>}
      </span>
      <div className="min-w-0 wrap-anywhere">{children}</div>
    </li>
  );
}
