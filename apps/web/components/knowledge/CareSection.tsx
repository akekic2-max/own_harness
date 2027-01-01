"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { formatRelative } from "@/lib/dates";
import { ExpandableText } from "./shared";
import { Switch } from "../Switch";
import { useCurator } from "./useCurator";

/** The nightly check in one card: what it does, how it went last time and when it runs. */
export function CareSection({ onFinished }: { onFinished: () => void }) {
  const { t, locale } = useT();
  const { curator, error, saving, load, save, run } = useCurator(onFinished);
  // Beim Tippen ist die Uhrzeit kurz unvollständig. Bis sie gespeichert ist, zählt das Getippte.
  const [time, setTime] = useState<string | null>(null);
  const last = curator?.last_run;
  const failed = last?.status === "error";

  function state(): string {
    if (curator?.running) return t("knowledge.curator.running");
    if (!last) return t("knowledge.curator.noRun");
    const date = formatRelative(last.started_at, locale);
    return t(failed ? "knowledge.curator.lastFailed" : "knowledge.curator.lastRun", { date });
  }

  return (
    <section className="surface rounded-3xl px-5 py-6 sm:px-7">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">{t("knowledge.learned.care")}</h2>
          <p className="mt-0.5 max-w-[42rem] text-sm text-fg-muted">{t("knowledge.learned.careHint")}</p>
        </div>
        <Switch
          label={t("knowledge.learned.care")}
          on={curator?.enabled ?? false}
          disabled={!curator || saving}
          onToggle={() => void save({ enabled: !curator?.enabled })}
        />
      </div>

      {curator && (
        <div className="mt-5 max-w-[46rem]">
          <p className={`font-medium ${failed && !curator.running ? "text-danger" : ""}`} aria-live="polite">
            {state()}
          </p>
          {last && !curator.running && (
            <ExpandableText
              text={failed ? (last.error ?? last.summary) : last.summary}
              className="mt-0.5 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap text-fg-muted"
              clampClass="line-clamp-2"
            />
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={() => void run()}
              disabled={saving || curator.running}
              className="btn-secondary"
            >
              {t("knowledge.curator.runNow")}
            </button>
            <label className="flex items-center gap-2 text-sm text-fg-muted">
              {t("knowledge.curator.dailyAt")}
              <input
                type="time"
                value={time ?? curator.time}
                onChange={(event) => {
                  const value = event.target.value;
                  setTime(value);
                  if (value) void save({ time: value }).then(() => setTime(null));
                }}
                className="rounded-lg border border-transparent bg-field px-2.5 py-1 text-sm text-fg focus-field"
              />
            </label>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {t("knowledge.curator.error", { error })}{" "}
          {!curator && (
            <button type="button" onClick={() => void load()} className="font-medium underline">
              {t("knowledge.shared.retry")}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
