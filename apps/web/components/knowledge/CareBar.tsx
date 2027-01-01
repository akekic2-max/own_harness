"use client";

import { dayWord, formatDay, formatTime } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { ShieldIcon } from "../Icons";
import { Switch } from "../Switch";
import { selectField } from "../ui";
import type { useCurator } from "./useCurator";

/** Die Uhrzeiten zur Auswahl, alle halbe Stunde. */
const TIMES = Array.from(
  { length: 48 },
  (_, index) => `${String(Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}`,
);

/** Die tägliche Prüfung in einer Leiste am Ende der Seite: wie sie zuletzt lief und wann sie läuft. */
export function CareBar({ curator, error, saving, load, save }: ReturnType<typeof useCurator>) {
  const { t, locale } = useT();
  const last = curator?.last_run;
  const failed = last?.status === "error" && !curator?.running;

  function state(): string {
    // Ohne Antwort vom Server steht hier nichts Falsches. Warum sie fehlt, sagt die Zeile darunter.
    if (!curator) return error ? "" : t("knowledge.shared.loading");
    if (curator.running) return t("knowledge.curator.running");
    if (!last) return t("knowledge.curator.noRun");
    return t(failed ? "knowledge.curator.lastFailed" : "knowledge.curator.lastRun", {
      day: dayWord(last.started_at, locale) ?? formatDay(last.started_at, locale),
      time: formatTime(last.started_at, locale),
    });
  }

  return (
    <section className="mt-auto pt-6 md:-mb-1">
      <div className="surface flex min-h-18 flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-5 py-3">
        <ShieldIcon className="h-6 w-6 shrink-0" />
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-row font-semibold">{t("knowledge.learned.care")}</h2>
          <p className="text-fg-muted" title={last?.summary ?? undefined}>
            <span className={failed ? "text-danger" : undefined} aria-live="polite">
              {state()}
            </span>{" "}
            {failed ? (last.error ?? last.summary) : t("knowledge.learned.careHint")}
          </p>
        </div>
        {curator && (
          <select
            value={curator.time}
            onChange={(event) => void save({ time: event.target.value })}
            aria-label={t("knowledge.learned.careTime")}
            className={selectField}
          >
            {/* Eine früher gewählte Zeit dazwischen bleibt wählbar. */}
            {[...new Set([...TIMES, curator.time])].sort().map((time) => (
              <option key={time} value={time}>
                {t("knowledge.curator.dailyAt", { time: time.replace(/^0/, "") })}
              </option>
            ))}
          </select>
        )}
        {curator && (
          <Switch
            label={t("knowledge.learned.care")}
            on={curator.enabled}
            disabled={saving}
            onToggle={() => void save({ enabled: !curator.enabled })}
          />
        )}
      </div>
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
