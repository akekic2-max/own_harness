"use client";

import { useState, type ReactNode } from "react";
import type { BrandChanges, BrandField, BrandValues } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { PencilIcon } from "../Icons";

/**
 * One part of the brand page: shows its content and turns into a form when someone edits it.
 * Without content it is only there for people who can fill it.
 */
export function BrandSection({
  title,
  plainTitle,
  fields,
  values,
  edited,
  canEdit,
  onEdit,
  form,
  children,
}: {
  title: string;
  /** Replaces the small heading while reading. */
  plainTitle?: ReactNode;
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
      <form onSubmit={save} className="space-y-4">
        <h3 className="text-base font-semibold">{title}</h3>
        {form(draft, (patch) => setDraft({ ...draft, ...patch }))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? t("knowledge.brand.saving") : t("knowledge.shared.save")}
          </button>
          <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-secondary">
            {t("knowledge.brand.cancel")}
          </button>
          {own && (
            <button
              type="button"
              onClick={reset}
              disabled={saving}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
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

  if (!hasContent(children) && !canEdit && !plainTitle) return null;
  return (
    <section>
      <div className="mb-2 flex min-h-8 items-center gap-3">
        {plainTitle ?? <h3 className="text-base font-semibold">{title}</h3>}
        {own && <span className="text-xs text-fg-subtle">{t("knowledge.brand.own")}</span>}
        {canEdit && (
          <button
            type="button"
            onClick={() => setDraft(values)}
            aria-label={t("knowledge.brand.editAria", { name: title })}
            className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
          >
            <PencilIcon className="h-3.5 w-3.5" />
            {t("knowledge.brand.edit")}
          </button>
        )}
      </div>
      {hasContent(children) || plainTitle ? (
        children
      ) : (
        <p className="text-fg-subtle">{t("knowledge.brand.nothing")}</p>
      )}
    </section>
  );
}

/** Ob in dem Abschnitt etwas steht. Mehrere leere Teile zählen zusammen auch als leer. */
function hasContent(children: ReactNode): boolean {
  return Array.isArray(children) ? children.some(Boolean) : Boolean(children);
}

/** Leere Zeilen einer Liste sind beim Tippen erlaubt, gespeichert werden sie nicht. */
function withoutBlanks<Value>(value: Value): Value {
  if (typeof value === "string") return value.trim() as Value;
  if (!Array.isArray(value)) return value;
  return value.filter((item) => typeof item !== "string" || item.trim()) as Value;
}
