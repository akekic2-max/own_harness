"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { listHeading } from "../ui";
import { ErrorCard } from "./shared";

/** A list in the knowledge window that starts short. Loading, errors and "nothing here" look the same everywhere. */
export function ListSection<Item>({
  title,
  items,
  error,
  onRetry,
  empty,
  children,
  footer,
  firstRows = 5,
}: {
  title?: string;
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
      {title && <h2 className={listHeading}>{title}</h2>}
      {error && <ErrorCard onRetry={onRetry}>{error}</ErrorCard>}
      {!items && !error && <p className="text-fg-muted">{t("knowledge.shared.loading")}</p>}
      {items?.length === 0 && <p className="text-fg-muted">{empty}</p>}
      {shown.length > 0 && <ul>{shown.map(children)}</ul>}
      <div className="-mx-3 mt-1 flex flex-wrap gap-1 empty:hidden">
        {hidden > 0 && (
          <button type="button" onClick={() => setAll(true)} className="btn-quiet">
            {t("knowledge.shared.showAll", { count: items?.length ?? 0 })}
          </button>
        )}
        {footer}
      </div>
    </section>
  );
}
