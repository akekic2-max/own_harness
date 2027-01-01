"use client";

import { useState, type ReactNode } from "react";
import type { BrandChanges, BrandField, BrandValues } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { PlusIcon } from "../Icons";
import { EditButton } from "./shared";

/**
 * One part of the brand page: shows its content and turns into a form when someone edits it.
 * Without content it is just a button for people who can fill it.
 */
export function BrandSection({
  title,
  quiet = false,
  hideTitle = false,
  fields,
  values,
  edited,
  canEdit,
  onEdit,
  form,
  children,
}: {
  title: string;
  /** Kleine graue Überschrift, wenn der Inhalt selbst groß dasteht. */
  quiet?: boolean;
  /** Der Inhalt spricht für sich. Vorgelesen wird die Überschrift trotzdem. */
  hideTitle?: boolean;
  fields: BrandField[];
  values: BrandValues;
  edited: BrandField[];
  canEdit: boolean;
  onEdit: (changes: BrandChanges) => Promise<void>;
  form: (draft: BrandValues, set: (patch: Partial<BrandValues>) => void) => ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState<BrandValues | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = fields.some((field) => edited.includes(field));

  async function send(changes: BrandChanges) {
    setSaving(true);
    setError(null);
    try {
      if (Object.keys(changes).length > 0) await onEdit(changes);
      setDraft(null);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // Nur wirklich Geändertes wird gespeichert. Der Rest folgt weiter den Dokumenten.
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || saving) return;
    const changed = fields
      .map((field) => [field, withoutBlanks(draft[field])] as const)
      .filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(values[field]));
    void send(Object.fromEntries(changed));
  }

  function reset() {
    if (!window.confirm(t("knowledge.brand.resetConfirm"))) return;
    void send(Object.fromEntries(fields.map((field) => [field, null])));
  }

  if (draft) {
    return (
      <form onSubmit={save} className="w-full space-y-4">
        <h3 className="text-lg font-semibold">{title}</h3>
        {form(draft, (patch) => setDraft({ ...draft, ...patch }))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? t("knowledge.shared.saving") : t("knowledge.shared.save")}
          </button>
          <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-secondary">
            {t("knowledge.shared.cancel")}
          </button>
          {own && (
            <button
              type="button"
              onClick={reset}
              disabled={saving}
              className="btn-quiet"
            >
              {t("knowledge.brand.reset")}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    );
  }

  // Was noch fehlt, ist nur ein Knopf zum Eintragen. So bleibt die Seite auf das Vorhandene beschränkt.
  if (!children) {
    return canEdit ? (
      <button
        type="button"
        onClick={() => setDraft(values)}
        className="btn-quiet inline-flex items-center gap-1.5"
      >
        <PlusIcon className="h-4 w-4" />
        {title}
      </button>
    ) : null;
  }
  return (
    <section className="group relative">
      <div className={hideTitle ? "sr-only" : "flex items-baseline gap-3"}>
        <h3 className={quiet ? "text-fg-muted" : "mb-1.5 text-lg font-semibold"}>{title}</h3>
        {own && <span className="text-sm text-fg-muted">{t("knowledge.brand.own")}</span>}
      </div>
      {children}
      {/* Der Stift liegt über der Ecke des Abschnitts und stört so beim Lesen nicht. */}
      {canEdit && <EditButton name={title} onClick={() => setDraft(values)} />}
    </section>
  );
}

/** Leere Zeilen einer Liste sind beim Tippen erlaubt, gespeichert werden sie nicht. */
function withoutBlanks<Value>(value: Value): Value {
  if (typeof value === "string") return value.trim() as Value;
  if (!Array.isArray(value)) return value;
  return value.filter((item) => typeof item !== "string" || item.trim()) as Value;
}
