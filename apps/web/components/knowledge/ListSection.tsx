"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
import { ErrorCard } from "./shared";

/** Bausteine für die Listen im Fenster „Wissen“. Alle Reiter sehen dadurch gleich aus. */

/** Heading with a count, a short explanation and, on the right, what one can do here. */
export function SectionHead({
  title,
  count = 0,
  hint,
  action,
}: {
  title: string;
  count?: number;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        <h2 className="flex items-baseline gap-2 text-base font-semibold">
          {title}
          {count > 0 && (
            <span className="text-sm font-normal text-fg-subtle tabular-nums">{count}</span>
          )}
        </h2>
        {hint && <p className="mt-0.5 text-sm text-fg-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/** A titled list that starts short. Loading, errors and "nothing here" look the same everywhere. */
export function ListSection<Item>({
  title,
  hint,
  action,
  tools,
  items,
  error,
  onRetry,
  empty,
  children,
  footer,
  firstRows = 5,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  /** Search or filters above the list. */
  tools?: ReactNode;
  items: Item[] | null;
  error: string | null;
  onRetry: () => void;
  empty: string;
  children: (item: Item) => ReactNode;
  footer?: ReactNode;
  firstRows?: number;
}) {
  const { t } = useT();
  const [all, setAll] = useState(false);
  // Für eine einzige weitere Zeile lohnt sich kein Knopf.
  const shown =
    items && !all && items.length > firstRows + 1 ? items.slice(0, firstRows) : (items ?? []);
  const hidden = (items?.length ?? 0) - shown.length;
  return (
    <section>
      <SectionHead title={title} count={items?.length} hint={hint} action={action} />
      {tools}
      {error && <div className="mt-3"><ErrorCard onRetry={onRetry}>{error}</ErrorCard></div>}
      {!items && !error && <p className="mt-3 text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>}
      {items?.length === 0 && <p className="mt-3 text-sm text-fg-subtle">{empty}</p>}
      {shown.length > 0 && <ul className="mt-2 divide-y divide-stroke">{shown.map(children)}</ul>}
      <div className="-mx-3 mt-1 flex flex-wrap gap-1 empty:hidden">
        {hidden > 0 && (
          <button type="button" onClick={() => setAll(true)} className={quietButton}>
            {t("knowledge.shared.showAll", { count: items?.length ?? 0 })}
          </button>
        )}
        {footer}
      </div>
    </section>
  );
}

export const quietButton =
  "rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-50";

/** One row: a title and, if needed, one line about it. A click opens the rest right below. */
export function ListRow({
  icon,
  title,
  line,
  meta,
  startOpen = false,
  children,
}: {
  icon?: ReactNode;
  title: string;
  line?: ReactNode;
  meta: string;
  startOpen?: boolean;
  /** Built only while the row is open. */
  children: () => ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-3 text-left hover:bg-hover"
      >
        {icon}
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold ${open ? "wrap-anywhere" : "truncate"}`}>{title}</span>
          {line && <span className="mt-0.5 block truncate text-sm text-fg-muted">{line}</span>}
        </span>
        <span className="hidden text-xs whitespace-nowrap text-fg-subtle sm:inline">{meta}</span>
        <ChevronIcon
          className={`h-4 w-4 shrink-0 text-fg-subtle transition-transform ${open ? "" : "-rotate-90"}`}
        />
      </button>
      {open && <div className={`animate-fade pt-2 pb-5 ${icon ? "sm:pl-13" : ""}`}>{children()}</div>}
    </li>
  );
}
