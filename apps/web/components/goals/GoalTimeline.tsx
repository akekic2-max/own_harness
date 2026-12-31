"use client";

import { useEffect, useState } from "react";
import { api, type DashboardGoal, type GoalUpdate } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatDay, formatRelative } from "@/lib/dates";
import { ResultFiles } from "./ResultFiles";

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
      {shown.map((update, index) => (
        <Step
          key={update.id}
          when={[several && update.agent_name, formatRelative(update.created_at, locale)]
            .filter(Boolean)
            .join(" · ")}
          latest={index === 0}
        >
          <p className="whitespace-pre-wrap">{update.done}</p>
          {update.id === latestId && (
            <ResultFiles
              files={goal.result_files.map((path) => ({
                name: path.split("/").pop() ?? path,
                url: api.libraryFileUrl(update.agent_id, path),
              }))}
            />
          )}
          {update.answer && (
            <p className="mt-1 text-fg-muted">{t(several ? "goals.timeline.answerTeam" : "goals.timeline.answer", { text: update.answer })}</p>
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
      <Step when={formatDay(goal.created, locale)} last>
        <p className="text-fg-muted">{t("goals.timeline.created")}</p>
      </Step>
    </ol>
  );
}

/** Ein Punkt auf der Linie. Der neueste ist gefüllt, damit man sofort sieht, wo es weitergeht. */
function Step({
  when,
  latest = false,
  last = false,
  children,
}: {
  when?: string;
  latest?: boolean;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className={`relative pl-7 text-[0.9375rem] leading-6 ${last ? "" : "pb-6"}`}>
      {!last && <span aria-hidden className="absolute top-3 -bottom-3 left-[5px] w-px bg-stroke-strong" />}
      <span
        aria-hidden
        className={`absolute top-1.5 left-0 h-[11px] w-[11px] rounded-full border-2 ${
          latest ? "border-(--tint) bg-(--tint)" : "border-stroke-strong bg-pane"
        }`}
      />
      {when && <p className="text-xs leading-6 text-fg-subtle">{when}</p>}
      {children}
    </li>
  );
}
