"use client";

import type { DashboardGoal, GoalMeasure as Measure } from "@/lib/api";
import { formatRelative } from "@/lib/dates";
import { useT } from "@/lib/i18n";

/** How far the measured value has come from its start to its target. */
export function GoalMeasure({ goal, measure }: { goal: DashboardGoal; measure: Measure }) {
  const { t, locale } = useT();
  const show = (value: number) =>
    `${value.toLocaleString(locale, { maximumFractionDigits: 4 })} ${measure.unit}`.trim();
  const reporter = goal.team.find((bot) => bot.id === measure.reported_by)?.name;
  return (
    <section className="tint-card rounded-3xl px-5 py-6 sm:px-7">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl leading-tight font-semibold tabular-nums">{show(measure.current)}</span>
        <span className="text-sm text-fg-muted">
          {measure.reported_at && reporter
            ? t("goals.measure.reported", {
                name: reporter,
                when: formatRelative(measure.reported_at, locale),
              })
            : t("goals.measure.notYet")}
        </span>
      </p>
      <div
        role="progressbar"
        aria-label={t("goals.measure.to", { value: show(measure.target) })}
        aria-valuenow={Math.round(share(measure) * 100)}
        className="mt-4 h-2 overflow-hidden rounded-full bg-active"
      >
        <div className="h-full rounded-full bg-success" style={{ width: `${share(measure) * 100}%` }} />
      </div>
      <p className="mt-2 flex justify-between text-sm text-fg-muted tabular-nums">
        <span>{t("goals.measure.from", { value: show(measure.start) })}</span>
        <span>{t("goals.measure.to", { value: show(measure.target) })}</span>
      </p>
    </section>
  );
}

// Manche Werte sollen sinken, etwa Kosten. Weil hier nur der Weg vom Start zum Ziel zählt, stimmt
// der Balken auch dann. Hinter dem Start und über dem Ziel bleibt er stehen.
function share({ start, target, current }: Measure): number {
  if (start === target) return current === target ? 1 : 0;
  return Math.min(1, Math.max(0, (current - start) / (target - start)));
}
