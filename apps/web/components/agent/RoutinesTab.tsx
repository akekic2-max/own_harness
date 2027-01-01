import { useState } from "react";
import type { Agent, Routine } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { PlusIcon } from "../Icons";
import { RoutineRow, type RoutineAction } from "./RoutineRow";
import { AddRoutineForm } from "./RoutineForms";
import { StatusText, type Hint } from "../StatusText";
import { useRoutines } from "./useRoutines";

/** Aufträge, die der Bot jeden Tag zu einer festen Uhrzeit (deutsche Zeit) selbst erledigt. */
export function RoutinesTab({ agent }: { agent: Agent }) {
  const { t } = useT();
  const [hint, setHint] = useState<Hint>(null);
  const [busy, setBusy] = useState<Partial<Record<RoutineAction, string>>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { routines, error, update, run, remove, add } = useRoutines(agent.id, (text) =>
    setHint({ text, error: true }),
  );

  // Jede Art von Aktion läuft nur einmal zur selben Zeit, damit ein Doppelklick nichts doppelt auslöst.
  async function act(action: RoutineAction, routine: Routine, work: () => Promise<void>, done?: MessageKey) {
    if (busy[action]) return;
    setBusy((current) => ({ ...current, [action]: routine.id }));
    setHint(null);
    try {
      await work();
      if (done) setHint({ text: t(done), error: false });
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setBusy((current) => ({ ...current, [action]: undefined }));
    }
  }

  function removeAfterConfirm(routine: Routine) {
    if (busy.remove) return;
    if (!window.confirm(t("agent.routines.deleteConfirm", { name: routine.name }))) return;
    void act("remove", routine, () => remove(routine), "agent.routines.deleted");
  }

  const busyWith = (routine: Routine) =>
    (["toggle", "run", "remove"] as const).filter((action) => busy[action] === routine.id);

  return (
    <section>
      <p className="mb-2 text-fg-muted md:text-md">{t("agent.routines.note", { name: agent.name })}</p>
      {error && <p className="text-danger">{error}</p>}
      {!routines && !error && <p className="text-fg-muted">{t("agent.common.loading")}</p>}
      {routines && (
        <>
          {routines.length === 0 && <p className="text-fg-muted">{t("agent.routines.empty")}</p>}
          <ul>
            {routines.map((routine) => (
              <RoutineRow
                key={routine.id}
                routine={routine}
                busy={busyWith(routine)}
                editing={editing === routine.id}
                editable={editing === null}
                onToggle={() => void act("toggle", routine, () => update(routine, { enabled: !routine.enabled }))}
                onRun={() => void act("run", routine, () => run(routine), "agent.routines.started")}
                onEdit={(open) => {
                  setEditing(open ? routine.id : null);
                  setHint(null);
                }}
                onSave={async (patch) => {
                  await update(routine, patch);
                  setEditing(null);
                  setHint({ text: t("agent.common.saved"), error: false });
                }}
                onRemove={() => removeAfterConfirm(routine)}
              />
            ))}
          </ul>

          <div className="mt-5 space-y-3">
            {adding ? (
              <AddRoutineForm
                onAdd={async (payload) => {
                  await add(payload);
                  setAdding(false);
                  setHint({ text: t("agent.routines.added"), error: false });
                }}
                onCancel={() => setAdding(false)}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAdding(true);
                  setHint(null);
                }}
                className="btn-primary btn-large flex items-center gap-2"
              >
                <PlusIcon className="h-4.5 w-4.5" />
                {t("agent.routines.new")}
              </button>
            )}
            <StatusText hint={hint} />
          </div>
        </>
      )}
    </section>
  );
}
