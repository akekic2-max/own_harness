"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ChevronIcon, CloseIcon } from "./Icons";
import { GoalDetail } from "./goals/GoalDetail";
import { GoalRow } from "./goals/GoalRow";
import { StatusLine } from "./goals/StatusLine";

type StatusFilter = "waiting" | "active" | "paused" | "completed" | "abandoned";

const TILE_ORDER: StatusFilter[] = ["waiting", "active", "paused", "completed", "abandoned"];
const TILE_LABEL_KEY: Record<StatusFilter, MessageKey> = {
  waiting: "goals.tile.waiting",
  active: "goals.tile.active",
  paused: "goals.tile.paused",
  completed: "goals.tile.completed",
  abandoned: "goals.tile.abandoned",
};

/** "Waiting" is a subset of active goals, so an active goal that waits counts in both tiles. */
function matches(goal: DashboardGoal, filter: StatusFilter): boolean {
  return filter === "waiting" ? goal.waiting : goal.status === filter;
}

/** Goals dashboard across all bots, with a detail view for one goal. */
export function GoalsWindow({
  agents,
  onClose,
  onOpenBot,
  onWaitingCount,
}: {
  agents: Agent[];
  onClose: () => void;
  onOpenBot: (agentId: string) => void;
  onWaitingCount: (count: number) => void;
}) {
  const { t, language } = useT();
  const [goals, setGoals] = useState<DashboardGoal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter | null>(null);
  const [selected, setSelected] = useState<{ agentId: string; slug: string } | null>(null);

  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const scroller = useRef<HTMLDivElement>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      setGoals(await api.allGoals());
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [language]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, attempt]);

  useEffect(() => {
    if (goals) onWaitingCount(goals.filter((goal) => goal.waiting).length);
  }, [goals, onWaitingCount]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [selected]);

  const bots = useMemo(() => {
    const map = new Map<string, string>();
    for (const goal of goals ?? []) map.set(goal.agent_id, goal.agent_name);
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [goals]);

  const activeFilter = agentFilter && bots.some((bot) => bot.id === agentFilter) ? agentFilter : null;

  // Goals of the selected bot (or all bots); the tiles count within this scope.
  const scoped = useMemo(
    () => (goals ?? []).filter((goal) => !activeFilter || goal.agent_id === activeFilter),
    [goals, activeFilter],
  );

  const counts = useMemo(() => {
    const next: Record<StatusFilter, number> = {
      waiting: 0,
      active: 0,
      paused: 0,
      completed: 0,
      abandoned: 0,
    };
    for (const goal of scoped) {
      for (const key of TILE_ORDER) if (matches(goal, key)) next[key] += 1;
    }
    return next;
  }, [scoped]);

  const visible = useMemo(() => {
    const filtered = scoped.filter((goal) =>
      statusFilter === null
        ? goal.status !== "completed" && goal.status !== "abandoned"
        : matches(goal, statusFilter),
    );
    // Waiting goals first, otherwise keep the API order (newest update first).
    return [...filtered].sort((a, b) => Number(b.waiting) - Number(a.waiting));
  }, [scoped, statusFilter]);

  const selectedGoal = selected
    ? goals?.find((goal) => goal.agent_id === selected.agentId && goal.slug === selected.slug)
    : undefined;
  const selectedAgent = selectedGoal
    ? agents.find((agent) => agent.id === selectedGoal.agent_id)
    : undefined;

  const tiles = TILE_ORDER.filter((key) => key !== "abandoned" || counts.abandoned > 0);

  const bannerGradient =
    "linear-gradient(120deg, color-mix(in srgb, var(--accent) 28%, black) 0%, color-mix(in srgb, var(--accent) 12%, black) 60%, color-mix(in srgb, var(--accent) 22%, black) 100%)";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("goals.window.title")}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full shrink-0" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          title={t("common.close")}
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-chrome/70 text-fg hover:bg-chrome"
        >
          <CloseIcon />
        </button>
      </div>

      <div ref={scroller} className="relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[68.75rem] px-6 pb-16">
          {selected ? (
            selectedGoal ? (
              <GoalDetail
                key={`${selectedGoal.agent_id}:${selectedGoal.slug}`}
                goal={selectedGoal}
                agent={selectedAgent}
                onBack={() => setSelected(null)}
                onOpenBot={onOpenBot}
                onRefreshAll={loadAll}
              />
            ) : (
              <div className="mt-4 space-y-3">
                {goals && (
                  <>
                    <p className="text-sm text-fg-muted">{t("goals.detail.missing")}</p>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="inline-flex items-center gap-1 rounded-lg text-sm text-fg-muted hover:text-fg"
                    >
                      <ChevronIcon className="h-4 w-4 rotate-90" />
                      {t("goals.detail.back")}
                    </button>
                  </>
                )}
                {!goals && !error && <StatusLine text={t("goals.loading")} />}
                {error && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                    {t("goals.error", { error })}
                  </p>
                )}
              </div>
            )
          ) : (
            <>
              <h1 className="mt-3 text-2xl font-semibold">{t("goals.window.title")}</h1>

              <div className="mt-5">
                {error && (
                  <div className="space-y-1">
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                      {t("goals.error", { error })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setAttempt((value) => value + 1)}
                      className="text-sm text-fg-muted hover:text-fg"
                    >
                      {t("goals.retry")}
                    </button>
                  </div>
                )}
                {!goals && !error && <StatusLine text={t("goals.loading")} />}
                {goals && goals.length === 0 && (
                  <p className="text-sm text-fg-muted">{t("goals.empty")}</p>
                )}

                {goals && goals.length > 0 && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        role="group"
                        aria-label={t("goals.filter.status")}
                        className="flex flex-wrap items-stretch gap-2"
                      >
                        {tiles.map((key) => (
                          <FilterTile
                            key={key}
                            label={t(TILE_LABEL_KEY[key])}
                            count={counts[key]}
                            active={statusFilter === key}
                            highlight={key === "waiting" && counts.waiting > 0}
                            onClick={() =>
                              setStatusFilter((current) => (current === key ? null : key))
                            }
                          />
                        ))}
                      </div>
                      {bots.length > 1 && (
                        <select
                          value={activeFilter ?? ""}
                          onChange={(event) => setAgentFilter(event.target.value || null)}
                          aria-label={t("goals.filter.label")}
                          className="ml-auto min-w-32 max-w-64 shrink-0 rounded-lg border border-stroke bg-chrome px-2.5 py-1.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          <option value="">{t("goals.filter.all")}</option>
                          {bots.map((bot) => (
                            <option key={bot.id} value={bot.id}>
                              {bot.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {visible.length === 0 ? (
                      <p className="text-sm text-fg-muted">
                        {scoped.length === 0 ? t("goals.emptyFilter") : t("goals.emptyStatus")}
                      </p>
                    ) : (
                      <ul className="divide-y divide-stroke border-y border-stroke">
                        {visible.map((goal) => (
                          <GoalRow
                            key={`${goal.agent_id}:${goal.slug}`}
                            goal={goal}
                            agent={agents.find((agent) => agent.id === goal.agent_id)}
                            showBotName={!activeFilter}
                            onOpen={() =>
                              setSelected({ agentId: goal.agent_id, slug: goal.slug })
                            }
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterTile({
  label,
  count,
  active,
  highlight = false,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  highlight?: boolean;
  onClick: () => void;
}) {
  const tone = active
    ? "border-accent bg-accent/10"
    : highlight
      ? "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15"
      : "border-stroke bg-card hover:bg-hover";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-w-[6.5rem] flex-1 flex-col items-start rounded-xl border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:flex-none ${tone}`}
    >
      <span
        className={`text-2xl font-semibold tabular-nums ${
          highlight
            ? "text-amber-700 dark:text-amber-400"
            : count === 0 && !active
              ? "text-fg-muted"
              : "text-fg"
        }`}
      >
        {count}
      </span>
      <span
        className={`mt-0.5 text-xs ${
          highlight ? "text-amber-800 dark:text-amber-300" : "text-fg-muted"
        }`}
      >
        {label}
      </span>
    </button>
  );
}
