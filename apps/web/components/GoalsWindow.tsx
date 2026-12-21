"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type Agent, type DashboardGoal } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ChevronIcon, CloseIcon } from "./Icons";
import { GoalCard } from "./goals/GoalCard";
import { GoalDetail } from "./goals/GoalDetail";
import { StatusLine } from "./goals/StatusLine";

type SectionKey = "waiting" | "active" | "paused" | "completed" | "abandoned";

const SECTION_KEYS: SectionKey[] = ["waiting", "active", "paused", "completed", "abandoned"];
const SECTION_LABEL_KEY: Record<SectionKey, MessageKey> = {
  waiting: "goals.section.waiting",
  active: "goals.section.active",
  paused: "goals.section.paused",
  completed: "goals.section.completed",
  abandoned: "goals.section.abandoned",
};
const COLLAPSIBLE: SectionKey[] = ["completed", "abandoned"];

const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

function sectionOf(goal: DashboardGoal): SectionKey {
  return goal.waiting ? "waiting" : goal.status;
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
  const { t } = useT();
  const [goals, setGoals] = useState<DashboardGoal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [agentFilter, setAgentFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ agentId: string; slug: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({
    completed: true,
    abandoned: true,
  });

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
  }, []);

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

  const visible = useMemo(
    () => (goals ?? []).filter((goal) => !activeFilter || goal.agent_id === activeFilter),
    [goals, activeFilter],
  );

  const grouped = useMemo(() => {
    const groups: Record<SectionKey, DashboardGoal[]> = {
      waiting: [],
      active: [],
      paused: [],
      completed: [],
      abandoned: [],
    };
    for (const goal of visible) groups[sectionOf(goal)].push(goal);
    return groups;
  }, [visible]);

  const selectedGoal = selected
    ? goals?.find((goal) => goal.agent_id === selected.agentId && goal.slug === selected.slug)
    : undefined;
  const selectedAgent = selectedGoal
    ? agents.find((agent) => agent.id === selectedGoal.agent_id)
    : undefined;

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
        <div className="mx-auto w-full max-w-[64rem] px-6 pb-16">
          <h1 className="mt-3 text-2xl font-semibold">{t("goals.window.title")}</h1>
          <p className="mt-1 text-sm text-fg-muted">{t("goals.window.subtitle")}</p>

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
              <div className="mt-6 space-y-3">
                {!goals && !error && <StatusLine text={t("goals.loading")} />}
                {error && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                    {t("goals.error", { error })}
                  </p>
                )}
                {goals && (
                  <>
                    <p className="text-sm text-fg-muted">{t("goals.emptyFilter")}</p>
                    <button type="button" onClick={() => setSelected(null)} className={secondaryButton}>
                      {t("goals.detail.back")}
                    </button>
                  </>
                )}
              </div>
            )
          ) : (
            <div className="mt-6 space-y-6">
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
                <>
                  <div
                    role="group"
                    aria-label={t("goals.filter.label")}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    <FilterPill active={!activeFilter} onClick={() => setAgentFilter(null)}>
                      {t("goals.filter.all")}
                    </FilterPill>
                    {bots.map((bot) => (
                      <FilterPill
                        key={bot.id}
                        active={activeFilter === bot.id}
                        onClick={() => setAgentFilter(bot.id)}
                      >
                        {bot.name}
                      </FilterPill>
                    ))}
                  </div>
                  {visible.length === 0 ? (
                    <p className="text-sm text-fg-muted">{t("goals.emptyFilter")}</p>
                  ) : (
                    SECTION_KEYS.map((key) => {
                      const items = grouped[key];
                      if (items.length === 0) return null;
                      const collapsible = COLLAPSIBLE.includes(key);
                      const isCollapsed = collapsible && Boolean(collapsed[key]);
                      return (
                        <section key={key}>
                          {collapsible ? (
                            <button
                              type="button"
                              aria-expanded={!isCollapsed}
                              onClick={() =>
                                setCollapsed((state) => ({ ...state, [key]: !state[key] }))
                              }
                              className="flex items-center gap-1.5 rounded-lg text-sm text-fg-muted hover:text-fg"
                            >
                              <ChevronIcon
                                className={`h-4 w-4 transition-transform ${
                                  isCollapsed ? "-rotate-90" : ""
                                }`}
                              />
                              <span>{t(SECTION_LABEL_KEY[key])}</span>
                              <span className="text-xs">{items.length}</span>
                            </button>
                          ) : (
                            <h2 className="flex items-center gap-1.5 text-sm text-fg-muted">
                              <span>{t(SECTION_LABEL_KEY[key])}</span>
                              <span className="text-xs">{items.length}</span>
                            </h2>
                          )}
                          {!isCollapsed && (
                            <ul className="mt-2 space-y-3">
                              {items.map((goal) => (
                                <GoalCard
                                  key={`${goal.agent_id}:${goal.slug}`}
                                  goal={goal}
                                  agent={agents.find((agent) => agent.id === goal.agent_id)}
                                  onOpen={() =>
                                    setSelected({ agentId: goal.agent_id, slug: goal.slug })
                                  }
                                />
                              ))}
                            </ul>
                          )}
                        </section>
                      );
                    })
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-2.5 py-1 text-xs ${
        active ? "bg-active text-fg" : "text-fg-muted hover:bg-hover hover:text-fg"
      }`}
    >
      {children}
    </button>
  );
}
