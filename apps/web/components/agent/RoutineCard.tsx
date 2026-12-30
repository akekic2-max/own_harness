import type { Routine } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { formatTimestamp } from "@/lib/dates";

/** Was man mit einer Routine tun kann. Solange etwas davon läuft, ist sein Knopf gesperrt. */
export type RoutineAction = "toggle" | "run" | "remove";

type Props = {
  routine: Routine;
  busy: RoutineAction[];
  onToggle: () => void;
  onRun: () => void;
  onEdit: () => void;
  onRemove: () => void;
};

/** Übersetzt den Status vom Server. Einen unbekannten zeigt die Oberfläche unverändert. */
const ROUTINE_STATUS_KEY: Record<string, MessageKey> = {
  ok: "agent.routines.status.ok",
  error: "agent.routines.status.error",
  skipped: "agent.routines.status.skipped",
};

/** Eine Routine mit Schalter, letztem Lauf und Knöpfen. */
export function RoutineCard(props: Props) {
  const { routine, busy } = props;
  const { t, locale } = useT();
  const failed = routine.last_status === "error";
  const statusKey = routine.last_status && ROUTINE_STATUS_KEY[routine.last_status];

  return (
    <li className="rounded-xl border border-stroke bg-pane p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{routine.name}</p>
            {routine.kind !== "custom" && (
              <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent">
                {t("agent.routines.standard")}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            {t("agent.routines.dailyAt", { time: routine.time })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-fg-muted">
            {routine.enabled
              ? t("agent.routines.enabled")
              : t("agent.routines.disabled")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={routine.enabled}
            aria-label={t("agent.routines.toggleAria", {
              name: routine.name,
              action: routine.enabled
                ? t("agent.routines.disable")
                : t("agent.routines.enable"),
            })}
            onClick={props.onToggle}
            disabled={busy.includes("toggle")}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
              routine.enabled ? "bg-accent" : "bg-stroke-strong"
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
                routine.enabled
                  ? "translate-x-4 bg-accent-fg"
                  : "bg-pane ring-1 ring-stroke"
              }`}
            />
          </button>
        </div>
      </div>

      <details className="mt-2 text-xs text-fg-muted">
        <summary className="cursor-pointer select-none hover:text-fg">
          {t("agent.routines.prompt")}
        </summary>
        <p className="mt-1 whitespace-pre-wrap">{routine.prompt}</p>
      </details>

      <div className="mt-2 space-y-1 text-xs text-fg-muted">
        {routine.running && (
          <p className="text-accent">{t("agent.routines.running")}</p>
        )}
        {routine.last_run_at ? (
          <>
            <p>
              {t("agent.routines.lastRun", {
                date: formatTimestamp(routine.last_run_at, locale),
              })}
              {routine.last_status && (
                <span
                  className={failed ? "text-danger" : undefined}
                >
                  {" "}
                  – {statusKey ? t(statusKey) : routine.last_status}
                </span>
              )}
            </p>
            {routine.last_message && (
              <p
                title={routine.last_message}
                className={`break-words ${failed ? "text-danger" : ""}`}
              >
                {truncateRoutineMessage(routine.last_message)}
              </p>
            )}
          </>
        ) : (
          !routine.running && <p>{t("agent.routines.notRun")}</p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={props.onRun}
          disabled={routine.running || busy.includes("run")}
          className="btn-primary"
        >
          {busy.includes("run")
            ? t("agent.routines.starting")
            : t("agent.routines.runNow")}
        </button>
        <button
          type="button"
          onClick={props.onEdit}
          className="btn-secondary"
        >
          {t("agent.common.edit")}
        </button>
        {routine.kind === "custom" && (
          <button
            type="button"
            onClick={props.onRemove}
            disabled={busy.includes("remove")}
            className="btn-danger"
          >
            {busy.includes("remove")
              ? t("agent.common.deleting")
              : t("agent.common.delete")}
          </button>
        )}
      </div>
    </li>
  );
}

/** Kürzt die Meldung des letzten Laufs auf eine Zeile. */
function truncateRoutineMessage(message: string, max = 160): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
