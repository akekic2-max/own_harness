import type { Routine, RoutinePatch } from "@/lib/api";
import { dayWord, formatDay, formatTimestamp } from "@/lib/dates";
import { useT, type MessageKey } from "@/lib/i18n";
import { ListRow } from "../ListRow";
import { Switch } from "../Switch";
import { EditRoutineForm } from "./RoutineForms";

/** Was man mit einer Routine tun kann. Solange etwas davon läuft, ist sein Knopf gesperrt. */
export type RoutineAction = "toggle" | "run" | "remove";

type Props = {
  routine: Routine;
  busy: RoutineAction[];
  editing: boolean;
  /** Falsch, solange an einer anderen Routine geschrieben wird. Sonst ginge deren Text verloren. */
  editable: boolean;
  onToggle: () => void;
  onRun: () => void;
  onEdit: (open: boolean) => void;
  onSave: (patch: RoutinePatch) => Promise<unknown>;
  onRemove: () => void;
};

/** Übersetzt den Status vom Server. Einen unbekannten zeigt die Oberfläche unverändert. */
const ROUTINE_STATUS_KEY: Record<string, MessageKey> = {
  ok: "agent.routines.status.ok",
  error: "agent.routines.status.error",
  skipped: "agent.routines.status.skipped",
};

/** Die mitgelieferten Routinen heißen nach dem, was sie tun. */
const STANDARD_NAME: Partial<Record<Routine["kind"], MessageKey>> = {
  dreaming: "agent.routines.dreaming",
  heartbeat: "agent.routines.heartbeat",
};

/** Eine Routine mit Uhrzeit, letztem Lauf und Schalter. Ein Klick zeigt den Auftrag und die Knöpfe. */
export function RoutineRow(props: Props) {
  const { routine } = props;
  const { t } = useT();
  const standard = STANDARD_NAME[routine.kind];
  const name = standard ? t(standard) : routine.name;

  return (
    <ListRow
      className="min-h-22!"
      locked={props.editing}
      icon={
        <span
          className={`w-16 shrink-0 text-[1.625rem] leading-none font-bold md:w-19.5 ${
            routine.enabled ? "" : "text-fg-muted"
          }`}
        >
          {routine.time.replace(/^0/, "")}
        </span>
      }
      title={name}
      line={<LastRun routine={routine} />}
      action={
        <Switch
          label={t("agent.routines.toggleAria", {
            name,
            action: t(routine.enabled ? "agent.routines.disable" : "agent.routines.enable"),
          })}
          on={routine.enabled}
          disabled={props.busy.includes("toggle")}
          onToggle={props.onToggle}
        />
      }
    >
      {() => (
        // Rückt bis unter den Namen ein, denn die Uhrzeit ist breiter als ein Symbol.
        <div className="sm:pl-8">
          {props.editing ? (
            <EditRoutineForm routine={routine} onSave={props.onSave} onCancel={() => props.onEdit(false)} />
          ) : (
            <Details {...props} />
          )}
        </div>
      )}
    </ListRow>
  );
}

/** Ein Satz dazu, wie es zuletzt lief. */
function LastRun({ routine }: { routine: Routine }) {
  const { t, locale } = useT();
  if (routine.running) return t("agent.routines.running");
  if (!routine.enabled) return t("agent.routines.disabled");
  if (!routine.last_run_at) return t("agent.routines.notRun");
  const day = dayWord(routine.last_run_at, locale) ?? formatDay(routine.last_run_at, locale);
  const key = routine.last_status && ROUTINE_STATUS_KEY[routine.last_status];
  const status = key ? t(key) : routine.last_status;
  return (
    <span className={routine.last_status === "error" ? "text-danger" : ""}>
      {t("agent.routines.lastRun", { date: [day, status].filter(Boolean).join(", ") })}
    </span>
  );
}

/** Der Auftrag, das Ergebnis des letzten Laufs und alles, was man mit der Routine tun kann. */
function Details({ routine, busy, editable, onRun, onEdit, onRemove }: Props) {
  const { t, locale } = useT();
  return (
    <div className="max-w-[52rem] space-y-3">
      <p className="whitespace-pre-wrap">{routine.prompt}</p>
      {routine.last_run_at && (
        <p
          className={`text-sm wrap-anywhere ${
            routine.last_status === "error" ? "text-danger" : "text-fg-muted"
          }`}
        >
          {formatTimestamp(routine.last_run_at, locale)}
          {routine.last_message && `: ${shorten(routine.last_message)}`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRun}
          disabled={routine.running || busy.includes("run")}
          className="btn-secondary"
        >
          {t(busy.includes("run") ? "agent.routines.starting" : "agent.routines.runNow")}
        </button>
        <button type="button" onClick={() => onEdit(true)} disabled={!editable} className="btn-secondary">
          {t("agent.common.edit")}
        </button>
        {routine.kind === "custom" && (
          <button
            type="button"
            onClick={onRemove}
            disabled={busy.includes("remove")}
            className="btn-danger"
          >
            {t(busy.includes("remove") ? "agent.common.deleting" : "agent.common.delete")}
          </button>
        )}
      </div>
    </div>
  );
}

/** Kürzt die Meldung des letzten Laufs auf eine Zeile. */
function shorten(message: string, max = 160): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
