"use client";

import { useT } from "@/lib/i18n";
import { SearchIcon } from "../Icons";
import { formField } from "../ui";
import type { DocFilter, KnowledgeDocumentsState } from "./useKnowledgeDocuments";

/** Search by name and choose a file type. */
export function DocumentFilters({
  docs,
  withTypes,
}: {
  docs: KnowledgeDocumentsState;
  withTypes: boolean;
}) {
  const { t } = useT();
  const filters: { key: DocFilter; label: string }[] = [
    { key: "all", label: t("knowledge.documents.filter.all") },
    { key: "pdf", label: "PDF" },
    { key: "docx", label: "Word" },
    { key: "text", label: "Text" },
  ];
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-4 h-5.5 w-5.5 -translate-y-1/2 text-fg-muted" />
        <input
          value={docs.docQuery}
          onChange={(event) => docs.setDocQuery(event.target.value)}
          placeholder={t("knowledge.documents.search")}
          aria-label={t("knowledge.documents.search")}
          className={`h-12 rounded-full! pl-12! ${formField}`}
        />
      </div>
      {withTypes && (
        <div className="flex flex-wrap items-center gap-1">
        {filters.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            onClick={() => docs.setDocFilter(key)}
            aria-pressed={docs.docFilter === key}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              docs.docFilter === key ? "bg-active text-fg" : "text-fg-muted hover:bg-hover hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
        </div>
      )}
    </div>
  );
}
