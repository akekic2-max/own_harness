import { useState } from "react";
import type { Routine } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { PlusIcon } from "../Icons";
import { RoutineCard, type RoutineAction } from "./RoutineCard";
import { AddRoutineForm, EditRoutineForm } from "./RoutineForms";
import { Section, StatusText, type Hint } from "./shared";
import { useRoutines } from "./useRoutines";

/** Aufträge, die der Bot jeden Tag zu einer festen Uhrzeit (deutsche Zeit) selbst erledigt. */
export function RoutinesTab({ agentId }: { agentId: string }) {
  const { t } = useT();
  const [hint, setHint] = useState<Hint>(null);
  const [busy, setBusy] = useState<Partial<Record<RoutineAction, string>>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { routines, error, update, run, remove, add } = useRoutines(agentId, (text) =>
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
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.routines.note")}</p>
        {error && <p className="text-sm text-danger">{error}</p>}
        {!routines && !error && <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>}
        {routines && (
          <>
            {routines.length === 0 && (
              <p className="text-sm text-fg-muted">{t("agent.routines.empty")}</p>
            )}
            {routines.length > 0 && (
              <ul className="space-y-2">
                {routines.map((routine) =>
                  editing === routine.id ? (
                    <li key={routine.id} className="rounded-xl border border-stroke bg-pane p-3.5">
                      <EditRoutineForm
                        routine={routine}
                        onSave={async (patch) => {
                          await update(routine, patch);
                          setEditing(null);
                          setHint({ text: t("agent.common.saved"), error: false });
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    </li>
                  ) : (
                    <RoutineCard
                      key={routine.id}
                      routine={routine}
                      busy={busyWith(routine)}
                      onToggle={() =>
                        void act("toggle", routine, () => update(routine, { enabled: !routine.enabled }))
                      }
                      onRun={() => void act("run", routine, () => run(routine), "agent.routines.started")}
                      onEdit={() => {
                        setEditing(routine.id);
                        setHint(null);
                      }}
                      onRemove={() => removeAfterConfirm(routine)}
                    />
                  ),
                )}
              </ul>
            )}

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
                className="btn-secondary inline-flex items-center gap-1.5"
              >
                <PlusIcon className="h-4 w-4" />
                {t("agent.routines.add")}
              </button>
            )}
            <StatusText hint={hint} />
          </>
        )}
      </div>
    </Section>
  );
}
