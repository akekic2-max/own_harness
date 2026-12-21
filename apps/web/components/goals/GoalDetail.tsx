"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type DashboardGoal, type GoalUpdate } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
import { Markdown } from "../Markdown";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { StatusLine } from "./StatusLine";
import { formatGoalDay, formatGoalTimestamp } from "./format";

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

const SOURCE_KEY: Record<GoalUpdate["source"], MessageKey> = {
  heartbeat: "goals.source.heartbeat",
  chat: "goals.source.chat",
};

/** Detail view of one goal: goal file fields, update timeline and heartbeat trigger. */
export function GoalDetail({
  goal,
  agent,
  onBack,
  onOpenBot,
  onRefreshAll,
}: {
  goal: DashboardGoal;
  agent?: Agent;
  onBack: () => void;
  onOpenBot: (agentId: string) => void;
  onRefreshAll: () => Promise<void>;
}) {
  const { t, locale } = useT();
  const [updates, setUpdates] = useState<GoalUpdate[] | null>(null);
  const [updatesError, setUpdatesError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [heartbeat, setHeartbeat] = useState<{ routineId: string } | null>(null);
  const [heartbeatStarting, setHeartbeatStarting] = useState(false);
  const [heartbeatError, setHeartbeatError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setUpdatesError(null);
    api
      .goalUpdates(goal.agent_id, goal.slug)
      .then((list) => active && setUpdates(list))
      .catch((error: Error) => active && setUpdatesError(error.message));
    return () => {
      active = false;
    };
  }, [goal.agent_id, goal.slug, reloadTick]);

  // Poll the heartbeat routine every 5 s after a manual start; leaving the view clears the timer.
  useEffect(() => {
    if (!heartbeat) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const routines = await api.routines(goal.agent_id);
        if (cancelled) return;
        const routine = routines.find((entry) => entry.id === heartbeat.routineId);
        if (routine?.running) {
          timer = setTimeout(() => void check(), 5000);
          return;
        }
        setHeartbeat(null);
        setReloadTick((tick) => tick + 1);
        void onRefreshAll();
      } catch (failure) {
        if (cancelled) return;
        setHeartbeat(null);
        setHeartbeatError((failure as Error).message);
      }
    };
    timer = setTimeout(() => void check(), 5000);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [heartbeat, goal.agent_id, onRefreshAll]);

  const startHeartbeat = useCallback(async () => {
    if (heartbeatStarting || heartbeat) return;
    setHeartbeatStarting(true);
    setHeartbeatError(null);
    try {
      const routines = await api.routines(goal.agent_id);
      const routine = routines.find((entry) => entry.kind === "heartbeat");
      if (!routine) {
        setHeartbeatError(t("goals.heartbeat.missing"));
        return;
      }
      if (!routine.running) await api.runRoutine(goal.agent_id, routine.id);
      setHeartbeat({ routineId: routine.id });
    } catch (failure) {
      setHeartbeatError((failure as Error).message);
    } finally {
      setHeartbeatStarting(false);
    }
  }, [goal.agent_id, heartbeat, heartbeatStarting, t]);

  function sourceLabel(source: GoalUpdate["source"]): string {
    return t(SOURCE_KEY[source] ?? "goals.source.chat");
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 rounded-lg text-sm text-fg-muted hover:text-fg"
      >
        <ChevronIcon className="h-4 w-4 rotate-90" />
        {t("goals.detail.back")}
      </button>

      <div className="mt-4 flex items-center gap-2 text-xs text-fg-muted">
        <GoalAgentAvatar agent={agent} name={goal.agent_name} />
        <span>{goal.agent_name}</span>
      </div>
      <h2 className="mt-1.5 text-2xl font-semibold">{goal.title}</h2>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onOpenBot(goal.agent_id)} className={secondaryButton}>
          {t("goals.detail.toBot")}
        </button>
        <button
          type="button"
          onClick={() => void startHeartbeat()}
          disabled={heartbeatStarting || heartbeat !== null}
          className={primaryButton}
        >
          {heartbeatStarting ? t("goals.heartbeat.starting") : t("goals.heartbeat.run")}
        </button>
      </div>
      {heartbeat && (
        <div className="mt-2">
          <StatusLine text={t("goals.heartbeat.running")} />
        </div>
      )}
      {heartbeatError && (
        <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
          {heartbeatError}
        </p>
      )}

      <section className="mt-6">
        <div className="rounded-2xl border border-stroke bg-card px-4 py-3.5">
          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-xs text-fg-muted">{t("goals.field.status")}</dt>
              <dd>
                <GoalStatusBadge status={goal.status} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">{t("goals.field.desiredOutcome")}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap">{goal.desired_outcome || "–"}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">{t("goals.field.currentState")}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap">{goal.current_state || "–"}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-muted">{t("goals.field.nextStep")}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap">{goal.next_step || "–"}</dd>
            </div>
          </dl>
          <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span>{t("goals.field.created", { date: formatGoalDay(goal.created, locale) })}</span>
            <span>{t("goals.field.updated", { date: formatGoalDay(goal.updated, locale) })}</span>
          </p>
        </div>
      </section>

      <section className="mt-6">
        <h2 className="text-sm text-fg-muted">{t("goals.timeline.title")}</h2>
        <div className="mt-3">
          {updatesError && (
            <div className="space-y-1">
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {t("goals.timeline.error", { error: updatesError })}
              </p>
              <button
                type="button"
                onClick={() => setReloadTick((tick) => tick + 1)}
                className="text-sm text-fg-muted hover:text-fg"
              >
                {t("goals.retry")}
              </button>
            </div>
          )}
          {!updates && !updatesError && <StatusLine text={t("goals.timeline.loading")} />}
          {updates && updates.length === 0 && (
            <p className="text-sm text-fg-muted">{t("goals.timeline.empty")}</p>
          )}
          {updates && updates.length > 0 && (
            <ol className="ml-1.5 space-y-6 border-l-2 border-stroke pl-5">
              {updates.map((update) => (
                <li key={update.id} className="relative">
                  <span
                    aria-hidden
                    className="absolute top-1 -left-6 h-2 w-2 rounded-full bg-fg-muted ring-4 ring-chrome"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                    <span>{formatGoalTimestamp(update.created_at, locale)}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        update.source === "heartbeat"
                          ? "bg-accent/10 text-accent"
                          : "bg-active text-fg-muted"
                      }`}
                    >
                      {sourceLabel(update.source)}
                    </span>
                  </div>
                  <div className="mt-2 space-y-2 text-sm">
                    <div>
                      <p className="text-xs font-medium text-fg-muted">
                        {t("goals.timeline.done")}
                      </p>
                      <div className="mt-0.5">
                        <Markdown text={update.done} />
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-fg-muted">
                        {t("goals.timeline.state")}
                      </p>
                      <div className="mt-0.5">
                        <Markdown text={update.state} />
                      </div>
                    </div>
                    {update.needs_user && (
                      <div>
                        <p className="text-xs font-medium text-accent">
                          {t("goals.timeline.needsYou")}
                        </p>
                        <div className="mt-0.5">
                          <Markdown text={update.needs_user} />
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}
