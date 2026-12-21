"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { RefreshIcon } from "../Icons";

export type DocumentKind = "pdf" | "docx" | "txt" | "md";

export type HintState = { text: string; error: boolean } | null;

export const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
export const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

const TYPE_LABELS: Record<DocumentKind, string> = {
  pdf: "PDF",
  docx: "DOCX",
  txt: "TXT",
  md: "MD",
};

const TYPE_BADGE: Record<DocumentKind, string> = {
  pdf: "bg-red-500/15 text-red-600 dark:text-red-400",
  docx: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  txt: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  md: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
};

export function documentKind(name: string): DocumentKind | null {
  const suffix = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (suffix === "pdf" || suffix === "docx" || suffix === "txt" || suffix === "md") {
    return suffix;
  }
  return null;
}

export function TypeBadge({ kind }: { kind: DocumentKind | null }) {
  const { t } = useT();
  if (!kind) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-hover px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
        {t("knowledge.shared.type.file")}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${TYPE_BADGE[kind]}`}
    >
      {TYPE_LABELS[kind]}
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

export function ErrorCard({
  children,
  onRetry,
}: {
  children: React.ReactNode;
  onRetry?: () => void;
}) {
  const { t } = useT();
  return (
    <div className="rounded-2xl border border-stroke bg-card p-5" role="alert">
      <p className="text-sm text-red-600 dark:text-red-400">{children}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={`${secondaryButton} mt-3`}>
          {t("knowledge.shared.retry")}
        </button>
      )}
    </div>
  );
}

export function SectionBlock({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm text-fg-muted">{label}</h2>
      </div>
      <div className="rounded-2xl border border-stroke bg-card px-4 py-3.5">{children}</div>
    </section>
  );
}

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

export function RefreshError({ error }: { error: string | null }) {
  const { t } = useT();
  if (!error) return null;
  return (
    <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">
      {t("knowledge.shared.refreshError", { error })}
    </p>
  );
}

export function StatusText({ hint }: { hint: HintState }) {
  if (!hint) return null;
  return (
    <p
      role="status"
      className={`text-xs ${hint.error ? "text-red-600 dark:text-red-400" : "text-fg-muted"}`}
    >
      {hint.text}
    </p>
  );
}
