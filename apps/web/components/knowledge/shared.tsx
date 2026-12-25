"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { PencilIcon, RefreshIcon } from "../Icons";

export type DocumentKind = "pdf" | "docx" | "txt" | "md";

export const primaryButton =
  "btn-primary";
export const secondaryButton =
  "btn-secondary";

const TYPE_LABELS: Record<DocumentKind, string> = {
  pdf: "PDF",
  docx: "DOCX",
  txt: "TXT",
  md: "MD",
};

/** Dokumenttyp nach der Dateiendung. Andere Typen nimmt das Wissen nicht an. */
export function documentKind(name: string): DocumentKind | null {
  const suffix = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (suffix === "pdf" || suffix === "docx" || suffix === "txt" || suffix === "md") {
    return suffix;
  }
  return null;
}

/** Kachel mit dem Dokumenttyp. Sie steht in der Zeile dort, wo sonst die Figur eines Bots ist. */
export function TypeTile({ name }: { name: string }) {
  const { t } = useT();
  const kind = documentKind(name);
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-hover text-2xs font-semibold text-fg-muted">
      {kind ? TYPE_LABELS[kind] : t("knowledge.shared.type.file")}
    </span>
  );
}

export function formatSize(bytes: number, locale: string): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
}

export function formatDate(value: string, locale: string): string {
  return new Date(value).toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Formate zu bauen ist langsam. Deshalb wird jedes nur einmal je Sprache gebaut. */
const DATE_TIME_FORMATS = new Map<string, Intl.DateTimeFormat>();

export function formatDateTime(value: string, locale: string): string {
  let format = DATE_TIME_FORMATS.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      timeZone: "Europe/Berlin",
      dateStyle: "medium",
      timeStyle: "short",
    });
    DATE_TIME_FORMATS.set(locale, format);
  }
  return format.format(new Date(value));
}

export function formatNumber(value: number, locale: string): string {
  return value.toLocaleString(locale);
}

/**
 * Langer Text, gekürzt mit „Mehr anzeigen“. Der Knopf erscheint nur, wenn wirklich etwas fehlt.
 */
export function ExpandableText({
  text,
  emptyText = "",
  className = "",
  clampClass = "line-clamp-3",
}: {
  text: string | null | undefined;
  emptyText?: string;
  className?: string;
  clampClass?: string;
}) {
  const { t } = useT();
  const value = text && text.trim() !== "" ? text : emptyText;
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [value]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    // Ob Text abgeschnitten ist, hängt von der Fensterbreite ab. Deshalb wird bei jeder Änderung
    // neu gemessen.
    const measure = () => {
      if (expanded) return;
      setTruncated(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, expanded, clampClass]);

  return (
    <div>
      <p ref={ref} className={`${className} ${expanded ? "" : clampClass}`}>
        {value}
      </p>
      {truncated && (
        <button
          type="button"
          onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded}
          className="mt-1.5 text-xs font-medium text-fg-muted hover:text-fg"
        >
          {expanded ? t("knowledge.shared.showLess") : t("knowledge.shared.showMore")}
        </button>
      )}
    </div>
  );
}

/** Fehler beim Laden mit einem Knopf zum Wiederholen. */
export function ErrorCard({
  children,
  onRetry,
}: {
  children: React.ReactNode;
  onRetry?: () => void;
}) {
  const { t } = useT();
  return (
    <div className="rounded-2xl surface p-5" role="alert">
      <p className="text-sm text-danger">{children}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={`${secondaryButton} mt-3`}>
          {t("knowledge.shared.retry")}
        </button>
      )}
    </div>
  );
}

/** Leiser Knopf „Ändern“ rechts neben einer Überschrift. */
export function EditButton({ name, onClick }: { name: string; onClick: () => void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("knowledge.shared.editAria", { name })}
      className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
    >
      <PencilIcon className="h-3.5 w-3.5" />
      {t("knowledge.shared.edit")}
    </button>
  );
}

/** Knopf „Neu auslesen“ für das Markenprofil. */
export function RefreshButton({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t } = useT();
  return (
    <button type="button" onClick={onRefresh} disabled={refreshing} className={secondaryButton}>
      <RefreshIcon className={`mr-1.5 inline h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
      {refreshing ? t("knowledge.shared.refreshing") : t("knowledge.shared.refresh")}
    </button>
  );
}

/** Fehler beim Neu-Auslesen. Das bisherige Profil bleibt trotzdem sichtbar. */
export function RefreshError({ error }: { error: string | null }) {
  const { t } = useT();
  if (!error) return null;
  return (
    <p className="mt-2 text-xs text-danger" role="alert">
      {t("knowledge.shared.refreshError", { error })}
    </p>
  );
}
