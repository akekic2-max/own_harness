import { useState } from "react";
import type { Routine, RoutinePatch, RoutinePayload } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { StatusText, type Hint } from "./shared";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

type Values = { name: string; prompt: string; time: string };
type FieldsProps = { values: Values; onChange: (values: Values) => void };

const input = "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";

/** Entfernt Leerzeichen am Rand, damit sie nicht als Eingabe zählen. */
const trimmed = (values: Values): Values => ({
  name: values.name.trim(),
  prompt: values.prompt.trim(),
  time: values.time.trim(),
});

/** Ändert eine Routine. Bei Dreaming und Heartbeat lässt sich nur die Uhrzeit ändern. */
export function EditRoutineForm(props: {
  routine: Routine;
  onSave: (patch: RoutinePatch) => Promise<unknown>;
  onCancel: () => void;
}) {
  const { routine } = props;
  const { t } = useT();
  const [values, setValues] = useState<Values>({
    name: routine.name,
    prompt: routine.prompt,
    time: routine.time,
  });
  const { saving, hint, setHint, submit } = useSubmit();
  const custom = routine.kind === "custom";

  // Schickt nur geänderte Felder.
  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { name, prompt, time } = trimmed(values);
    if (!time) return setHint({ text: t("agent.routines.timeRequired"), error: true });
    if (!TIME_PATTERN.test(time)) return setHint({ text: t("agent.routines.timeInvalid"), error: true });
    if (custom && (!name || !prompt)) {
      return setHint({ text: t("agent.routines.editRequired"), error: true });
    }
    const patch: RoutinePatch = {};
    if (custom && name !== routine.name) patch.name = name;
    if (custom && prompt !== routine.prompt) patch.prompt = prompt;
    if (time !== routine.time) patch.time = time;
    if (Object.keys(patch).length === 0) {
      return setHint({ text: t("agent.common.noChanges"), error: false });
    }
    void submit(() => props.onSave(patch));
  }

  return (
    <form onSubmit={save} className="space-y-3">
      {custom ? (
        <TextFields values={values} onChange={setValues} />
      ) : (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{routine.name}</p>
          <p className="text-xs text-fg-muted">{t("agent.routines.promptReadonly")}</p>
          <p className="whitespace-pre-wrap text-xs text-fg-muted">{routine.prompt}</p>
        </div>
      )}
      <TimeField values={values} onChange={setValues} />
      <Buttons label={t("agent.common.save")} saving={saving} hint={hint} onCancel={props.onCancel} />
    </form>
  );
}

/** Legt eine neue Routine an. */
export function AddRoutineForm(props: {
  onAdd: (payload: RoutinePayload) => Promise<unknown>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [values, setValues] = useState<Values>({ name: "", prompt: "", time: "09:00" });
  const { saving, hint, setHint, submit } = useSubmit();

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = trimmed(values);
    if (!payload.name || !payload.prompt || !payload.time) {
      return setHint({ text: t("agent.routines.addRequired"), error: true });
    }
    if (!TIME_PATTERN.test(payload.time)) {
      return setHint({ text: t("agent.routines.timeInvalid"), error: true });
    }
    void submit(() => props.onAdd(payload));
  }

  return (
    <form onSubmit={add} className="space-y-3 rounded-xl border border-stroke bg-pane p-3.5">
      <p className="text-sm font-medium">{t("agent.routines.new")}</p>
      <TextFields values={values} onChange={setValues} />
      <TimeField values={values} onChange={setValues} />
      <Buttons label={t("agent.common.add")} saving={saving} hint={hint} onCancel={props.onCancel} />
    </form>
  );
}

/** Speichert einmal zur selben Zeit. Klappt es, schließt der Reiter das Formular, sonst steht hier der Fehler. */
function useSubmit() {
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  async function submit(save: () => Promise<unknown>) {
    if (saving) return;
    setSaving(true);
    setHint(null);
    try {
      await save();
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return { saving, hint, setHint, submit };
}

/** Name und Auftrag, beim Anlegen und beim Ändern gleich. */
function TextFields({ values, onChange }: FieldsProps) {
  const { t } = useT();
  return (
    <>
      <Field label={t("agent.common.name")}>
        <input
          value={values.name}
          onChange={(event) => onChange({ ...values, name: event.target.value })}
          maxLength={60}
          aria-label={t("agent.common.name")}
          className={input}
        />
      </Field>
      <Field label={t("agent.routines.prompt")}>
        <textarea
          value={values.prompt}
          onChange={(event) => onChange({ ...values, prompt: event.target.value })}
          rows={4}
          maxLength={4000}
          aria-label={t("agent.routines.prompt")}
          className={`${input} resize-y`}
        />
      </Field>
    </>
  );
}

function TimeField({ values, onChange }: FieldsProps) {
  const { t } = useT();
  return (
    <Field label={t("agent.routines.time")}>
      <input
        type="time"
        value={values.time}
        onChange={(event) => onChange({ ...values, time: event.target.value })}
        aria-label={t("agent.routines.time")}
        className={`${input} max-w-[10rem]`}
      />
    </Field>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[0.8125rem] font-medium text-fg-muted">{label}</span>
      {children}
    </label>
  );
}

function Buttons(props: { label: string; saving: boolean; hint: Hint; onCancel: () => void }) {
  const { t } = useT();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="submit" disabled={props.saving} className="btn-primary">
        {props.saving ? t("agent.common.saving") : props.label}
      </button>
      <button type="button" onClick={props.onCancel} disabled={props.saving} className="btn-secondary">
        {t("agent.common.cancel")}
      </button>
      <StatusText hint={props.hint} />
    </div>
  );
}
