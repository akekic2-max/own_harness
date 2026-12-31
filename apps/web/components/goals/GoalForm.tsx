"use client";

import { useState } from "react";
import type { GoalDraft, GoalMeasureInput, GoalStatus } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { GOAL_STATUS_LABELS, GOAL_STATUS_ORDER } from "./GoalStatusBadge";

const field = "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";

type Values = GoalDraft & { status?: GoalStatus; measure?: GoalMeasureInput | null };

// Zahlen bleiben beim Tippen Text, sonst verschwände etwa das Komma in „2,“ sofort wieder.
type MeasureText = { unit: string; start: string; target: string };

/** Fields of one goal, used to check a new goal and to edit an existing one. */
export function GoalForm({
  initial,
  saveLabel,
  onSave,
  onCancel,
}: {
  initial: Values;
  saveLabel?: string;
  onSave: (values: Values) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [values, setValues] = useState<Values>({
    title: initial.title,
    desired_outcome: initial.desired_outcome,
    next_step: initial.next_step,
    // Ein neues Ziel hat noch keinen Status; das Feld erscheint dann nicht.
    ...(initial.status && { status: initial.status }),
  });
  const [measure, setMeasure] = useState<MeasureText>({
    unit: initial.measure?.unit ?? "",
    start: asText(initial.measure?.start),
    target: asText(initial.measure?.target),
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Values>) => setValues((current) => ({ ...current, ...patch }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!values.title.trim() || !values.desired_outcome.trim() || !values.next_step.trim()) {
      setError(t("goals.form.required"));
      return;
    }
    const measured = readMeasure(measure);
    if (measured === undefined) {
      setError(t("goals.measure.invalid"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ ...values, measure: measured });
    } catch (failure) {
      setError((failure as Error).message);
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} className="space-y-4">
      <Field label={t("goals.form.title")}>
        <input
          value={values.title}
          onChange={(event) => set({ title: event.target.value })}
          maxLength={120}
          className={field}
        />
      </Field>
      <Field label={t("goals.detail.outcome")}>
        <textarea
          value={values.desired_outcome}
          onChange={(event) => set({ desired_outcome: event.target.value })}
          rows={4}
          maxLength={1000}
          className={`${field} resize-y`}
        />
      </Field>
      <Field label={t("goals.detail.next")}>
        <textarea
          value={values.next_step}
          onChange={(event) => set({ next_step: event.target.value })}
          rows={2}
          maxLength={500}
          className={`${field} resize-y`}
        />
      </Field>
      {/* Freiwillig: Nicht jedes Ziel lässt sich in einer Zahl messen. */}
      <fieldset>
        <legend className="text-[0.8125rem] font-medium text-fg-muted">
          {t("goals.measure.legend")}
        </legend>
        <div className="mt-1.5 grid gap-3 sm:grid-cols-3">
          {(["start", "target", "unit"] as const).map((key) => (
            <input
              key={key}
              value={measure[key]}
              onChange={(event) => setMeasure((now) => ({ ...now, [key]: event.target.value }))}
              inputMode={key === "unit" ? "text" : "decimal"}
              maxLength={key === "unit" ? 30 : 20}
              aria-label={t(`goals.measure.${key}`)}
              placeholder={t(`goals.measure.${key}`)}
              className={field}
            />
          ))}
        </div>
      </fieldset>
      {values.status && (
        <Field label={t("goals.form.status")}>
          <select
            value={values.status}
            onChange={(event) => set({ status: event.target.value as GoalStatus })}
            className={field}
          >
            {GOAL_STATUS_ORDER.map((status) => (
              <option key={status} value={status}>
                {t(GOAL_STATUS_LABELS[status])}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className="btn-primary">
          {saving ? t("goals.form.saving") : (saveLabel ?? t("goals.form.save"))}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="btn-secondary">
          {t("goals.form.cancel")}
        </button>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

const asText = (value?: number) => (value === undefined ? "" : String(value).replace(".", ","));

/** Reads the measured value: null without one, undefined when a number is missing or wrong. */
function readMeasure({ unit, start, target }: MeasureText): GoalMeasureInput | null | undefined {
  if (!start.trim() && !target.trim()) return null;
  const [from, to] = [start, target].map((text) =>
    text.trim() ? Number(text.trim().replace(",", ".")) : NaN,
  );
  if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
  return { unit: unit.trim(), start: from, target: to };
}

/** A labelled form field. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-[0.8125rem] font-medium text-fg-muted">{label}</span>
      {children}
    </label>
  );
}
