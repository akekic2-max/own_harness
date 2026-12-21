"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon, RefreshIcon } from "../Icons";
import { ExpandableText } from "../knowledge/shared";
import { GoalAgentAvatar } from "./GoalAgentAvatar";
import { GoalStatusBadge } from "./GoalStatusBadge";
import { StatusLine } from "./StatusLine";
import { formatGoalDay } from "./format";

const secondaryButton =
  "btn-secondary";

/** Detail view of one goal: status card, open approvals beside it and the heartbeat trigger. */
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
  const [heartbeat, setHeartbeat] = useState<{ routineId: string } | null>(null);
  const [heartbeatStarting, setHeartbeatStarting] = useState(false);
  const [heartbeatError, setHeartbeatError] = useState<string | null>(null);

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

        <section
          className={`min-w-0 rounded-2xl border p-5 ${
            waitingText ? "border-warning/40 bg-warning/10" : "border-stroke bg-card"
          }`}
        >
          <h2
            className={`flex items-center gap-2 text-sm leading-6 font-semibold ${
              waitingText ? "text-warning" : "text-fg-muted"
            }`}
          >
            {waitingText && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
            )}
            {t("goals.waiting.title")}
          </h2>
          <div className="mt-2 text-[0.9375rem] leading-6">
            {waitingText ? (
              <>
                <ApprovalText text={waitingText} />
                <button
                  type="button"
                  onClick={() => onOpenBot(goal.agent_id)}
                  className="btn-primary mt-4"
                >
                  {t("goals.waiting.answer")}
                </button>
              </>
            ) : (
              <p className="text-fg-muted">{t("goals.waiting.none")}</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/** One row of the status card: a short label on the left, the bot's text on the right. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 border-t border-stroke px-5 py-4 first:border-t-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="self-start text-sm leading-6 font-semibold">{label}</dt>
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
