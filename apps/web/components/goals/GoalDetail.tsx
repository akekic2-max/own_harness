"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Agent, type DashboardGoal, type GoalUpdate } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ChevronIcon, RefreshIcon } from "../Icons";
import { Markdown } from "../Markdown";
import { ExpandableText } from "../knowledge/shared";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { StatusLine } from "./StatusLine";
import { formatGoalDay, formatGoalRelative, formatGoalTimestamp } from "./format";

const secondaryButton =
  "btn-secondary";

const SOURCE_KEY: Record<GoalUpdate["source"], MessageKey> = {
  heartbeat: "goals.source.heartbeat",
  chat: "goals.source.chat",
};

// Markdown rendered as body text: `prose` defaults to 16px and large paragraph margins.
const MARKDOWN_BODY =
  "text-sm leading-relaxed [&_.prose]:text-sm [&_.prose]:leading-relaxed [&_.prose]:text-fg " +
  "[&_.prose_p]:my-1 [&_.prose_ul]:my-1 [&_.prose_ol]:my-1 [&_.prose_li]:my-0 " +
  "[&_.prose_ul]:list-disc [&_.prose_ul]:pl-4 [&_.prose_ol]:list-decimal [&_.prose_ol]:pl-4 " +
  "[&_.prose_pre]:my-1.5 [&_.prose_pre]:text-xs " +
  "[&_.prose_h1]:my-1 [&_.prose_h1]:text-sm [&_.prose_h2]:my-1 [&_.prose_h2]:text-sm " +
  "[&_.prose_h3]:my-1 [&_.prose_h3]:text-sm [&_.prose_h4]:my-1 [&_.prose_h4]:text-sm";

/** Detail view of one goal: goal fields, update timeline and heartbeat trigger. */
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
  const { t, locale, language } = useT();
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
  }, [goal.agent_id, goal.slug, reloadTick, language]);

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

  const waitingText = goal.waiting ? (goal.last_update?.needs_user?.trim() ?? "") : "";

  return (
    <div className="mx-auto max-w-[46rem] pt-5 pb-4">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex h-8 items-center gap-1 rounded-lg pr-3 pl-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
      >
        <ChevronIcon className="h-4 w-4 rotate-90" />
        {t("goals.detail.back")}
      </button>

      <header className="mt-5">
        <div className="flex items-center gap-2 text-sm text-fg-muted">
          <GoalAgentAvatar agent={agent} name={goal.agent_name} />
          <span className="truncate">{goal.agent_name}</span>
        </div>
        <h1 className="mt-2.5 text-2xl leading-tight font-semibold">{goal.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
          <GoalStatusBadge status={goal.status} />
          <span>{t("goals.field.created", { date: formatGoalDay(goal.created, locale) })}</span>
          <span>{t("goals.field.updated", { date: formatGoalDay(goal.updated, locale) })}</span>
        </div>
      </header>

      {waitingText && (
        <section className="mt-6 rounded-2xl border border-warning/40 bg-warning/10 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-warning">
            <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
            {t("goals.waiting.title")}
          </h2>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-fg">{waitingText}</p>
          <button
            type="button"
            onClick={() => onOpenBot(goal.agent_id)}
            className="btn-primary mt-3.5"
          >
            {t("goals.waiting.answer")}
          </button>
        </section>
      )}

      <div className="mt-6 space-y-3">
        <Step number={1} label={t("goals.field.desiredOutcome")}>
          <ExpandableText
            text={goal.desired_outcome}
            emptyText="–"
            className="text-sm leading-relaxed whitespace-pre-wrap"
            clampClass="line-clamp-4"
          />
        </Step>
        <Step number={2} label={t("goals.field.currentState")}>
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {goal.current_state.trim() || "–"}
          </p>
        </Step>
        <Step number={3} label={t("goals.field.nextStep")}>
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {goal.next_step.trim() || "–"}
          </p>
        </Step>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!waitingText && (
          <button type="button" onClick={() => onOpenBot(goal.agent_id)} className={secondaryButton}>
            {t("goals.detail.toBot")}
          </button>
        )}
        <button
          type="button"
          onClick={() => void startHeartbeat()}
          disabled={heartbeatStarting || heartbeat !== null}
          title={t("goals.heartbeat.hint")}
          className={`${secondaryButton} inline-flex items-center gap-1.5`}
        >
          <RefreshIcon
            className={`h-4 w-4 ${heartbeatStarting || heartbeat ? "animate-spin" : ""}`}
          />
          {heartbeatStarting ? t("goals.heartbeat.starting") : t("goals.heartbeat.run")}
        </button>
        {heartbeat && <StatusLine text={t("goals.heartbeat.running")} />}
      </div>
      {heartbeatError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {heartbeatError}
        </p>
      )}

      <section className="mt-10 border-t border-stroke pt-6">
        <h2 className="text-base font-semibold">{t("goals.timeline.title")}</h2>
        <div className="mt-4">
          {updatesError && (
            <div className="space-y-1">
              <p role="alert" className="text-sm text-danger">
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
            <ol className="ml-1.5 space-y-6 border-l border-stroke-strong pl-5">
              {updates.map((update) => (
                <TimelineEntry key={update.id} update={update} locale={locale} />
              ))}
            </ol>
          )}
        </div>
      </section>
    </div>
  );
}

/** One numbered card of the goal: what is wanted, where it stands, what happens next. */
function Step({
  number,
  label,
  children,
}: {
  number: number;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex gap-3.5 rounded-2xl border border-stroke bg-card p-4">
      <span
        aria-hidden
        className="mt-px flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-active text-xs font-semibold text-fg-muted tabular-nums"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm leading-6 font-semibold">{label}</h2>
        <div className="mt-1 text-fg-muted [&_p]:text-fg">{children}</div>
      </div>
    </section>
  );
}

function TimelineEntry({ update, locale }: { update: GoalUpdate; locale: string }) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const doneRef = useRef<HTMLDivElement>(null);

  const state = update.state.trim();
  const needsUser = update.needs_user?.trim() ?? "";
  const hasDetails = Boolean(state || needsUser);

  // Detect whether the 2-line preview really hides text (only then is "Mehr anzeigen" needed).
  useEffect(() => {
    const element = doneRef.current?.querySelector<HTMLElement>(".prose");
    if (!element) return;
    const measure = () => {
      if (expanded) return;
      setOverflowing(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [update.done, expanded]);

  const expandable = hasDetails || overflowing;

  return (
    <li className="relative">
      <span
        aria-hidden
        className="absolute top-1.5 -left-[24.5px] h-2 w-2 rounded-full bg-fg-subtle ring-4 ring-chrome"
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span title={formatGoalTimestamp(update.created_at, locale)}>
          {formatGoalRelative(update.created_at, locale)}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-2xs font-medium ${
            update.source === "heartbeat"
              ? "bg-accent/10 text-accent"
              : "bg-active text-fg-muted"
          }`}
        >
          {t(SOURCE_KEY[update.source] ?? "goals.source.chat")}
        </span>
      </div>
      <div
        ref={doneRef}
        className={`${MARKDOWN_BODY} mt-1 ${expanded ? "" : "[&_.prose]:line-clamp-2"}`}
      >
        <Markdown text={update.done} />
      </div>
      {expanded && (
        <div className="mt-2.5 space-y-2.5">
          {state && (
            <div>
              <p className="text-xs font-medium text-fg-muted">{t("goals.field.currentState")}</p>
              <div className={`mt-0.5 ${MARKDOWN_BODY}`}>
                <Markdown text={update.state} />
              </div>
            </div>
          )}
          {needsUser && (
            <div>
              <p className="text-xs font-medium text-warning">
                {t("goals.timeline.needsYou")}
              </p>
              <div className={`mt-0.5 ${MARKDOWN_BODY}`}>
                <Markdown text={needsUser} />
              </div>
            </div>
          )}
        </div>
      )}
      {expandable && (
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          className="mt-1 text-xs font-medium text-fg-muted hover:text-fg"
        >
          {expanded ? t("knowledge.shared.showLess") : t("knowledge.shared.showMore")}
        </button>
      )}
    </li>
  );
}
