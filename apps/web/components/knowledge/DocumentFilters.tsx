"use client";

import { useT } from "@/lib/i18n";
import { SearchIcon } from "../Icons";
import type { DocFilter, KnowledgeDocumentsState } from "./useKnowledgeDocuments";

/** Search by name and choose a file type. */
export function DocumentFilters({ docs }: { docs: KnowledgeDocumentsState }) {
  const { t } = useT();
  const filters: { key: DocFilter; label: string }[] = [
    { key: "all", label: t("knowledge.documents.filter.all") },
    { key: "pdf", label: "PDF" },
    { key: "docx", label: "Word" },
    { key: "text", label: "Text" },
  ];
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <div className="relative min-w-48 flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-fg-muted" />
        <input
          value={docs.docQuery}
          onChange={(event) => docs.setDocQuery(event.target.value)}
          placeholder={t("knowledge.documents.search")}
          aria-label={t("knowledge.documents.search")}
          className="w-full rounded-lg border border-transparent bg-field py-1.5 pr-3 pl-9 text-sm focus-field"
        />
      </div>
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
    </div>
  );
}
