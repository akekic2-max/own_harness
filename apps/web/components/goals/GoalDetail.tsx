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
    <div className="mx-auto max-w-[66rem] pt-5 pb-4">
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

      <div className="mt-6 grid gap-x-8 gap-y-8 min-[1000px]:grid-cols-[minmax(0,1fr)_21rem] min-[1000px]:items-start">
        <div className="min-w-0">
          <dl className="overflow-hidden rounded-2xl border border-stroke bg-card">
            <Fact label={t("goals.field.desiredOutcome")}>
              <ExpandableText
                text={goal.desired_outcome}
                emptyText="–"
                className="whitespace-pre-wrap"
                clampClass="line-clamp-3"
              />
            </Fact>
            <Fact label={t("goals.field.currentState")}>
              <p className="whitespace-pre-wrap">{goal.current_state.trim() || "–"}</p>
            </Fact>
            <Fact label={t("goals.field.nextStep")}>
              <p className="whitespace-pre-wrap">{goal.next_step.trim() || "–"}</p>
            </Fact>
            <Fact label={t("goals.waiting.title")} tone={waitingText ? "warning" : "quiet"}>
              {waitingText ? (
                <>
                  <ApprovalText text={waitingText} />
                  <button
                    type="button"
                    onClick={() => onOpenBot(goal.agent_id)}
                    className="btn-secondary mt-3"
                  >
                    {t("goals.waiting.answer")}
                  </button>
                </>
              ) : (
                <p className="text-fg-muted">{t("goals.waiting.none")}</p>
              )}
            </Fact>
          </dl>

          <div className="mt-6 flex flex-wrap items-center gap-2">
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
        </div>

        <section className="min-w-0 border-t border-stroke pt-6 min-[1000px]:border-t-0 min-[1000px]:pt-0">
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
    </div>
  );
}

/** One row of the status card: a short label on the left, the bot's text on the right. */
function Fact({
  label,
  tone = "default",
  children,
}: {
  label: string;
  tone?: "default" | "warning" | "quiet";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid gap-x-6 gap-y-1 border-t border-stroke px-5 py-4 first:border-t-0 sm:grid-cols-[9.5rem_minmax(0,1fr)] ${
        tone === "warning" ? "bg-warning/10" : ""
      }`}
    >
      <dt
        className={`flex items-center gap-2 self-start text-sm leading-6 font-semibold ${
          tone === "warning" ? "text-warning" : tone === "quiet" ? "text-fg-muted" : "text-fg"
        }`}
      >
        {tone === "warning" && (
          <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
        )}
        {label}
      </dt>
      <dd className="min-w-0 text-[0.9375rem] leading-6">{children}</dd>
    </div>
  );
}

const BULLET_LINE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
// "(1) …, (2) …" inside one sentence, as bots write it when they ask for several decisions.
const NUMBERED_ITEM = /\s*\((\d+)\)\s*/;

type Approval = { intro: string; items: string[]; outro: string };

/** Split the bot's request into its single decisions; returns no items for plain prose. */
function parseApproval(text: string): Approval {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const bullets = lines.map((line) => BULLET_LINE.exec(line)?.[1] ?? null);
  if (bullets.some((item) => item !== null)) {
    const first = bullets.findIndex((item) => item !== null);
    const last = bullets.findLastIndex((item) => item !== null);
    return {
      intro: lines.slice(0, first).join(" "),
      items: bullets.slice(first, last + 1).filter((item): item is string => item !== null),
      outro: lines.slice(last + 1).join(" "),
    };
  }
  // split() with one capture group yields [intro, "1", item, "2", item, ...].
  const parts = text.split(NUMBERED_ITEM);
  const items: string[] = [];
  for (let index = 2; index < parts.length; index += 2) {
    const item = parts[index].replace(/[,;]\s*$/, "").trim();
    if (item) items.push(item);
  }
  if (items.length < 2) return { intro: text, items: [], outro: "" };
  // A closing sentence after the last point belongs below the list, not into the point.
  const tail = /^(.*?[.!?])\s+(\p{Lu}.*)$/su.exec(items[items.length - 1]);
  if (tail) items[items.length - 1] = tail[1].replace(/\.$/, "");
  return { intro: parts[0].trim(), items, outro: tail ? tail[2] : "" };
}

/** What the bot needs from the user; several points become a list. */
function ApprovalText({ text }: { text: string }) {
  const { intro, items, outro } = parseApproval(text);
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
