"use client";

import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { SearchIcon } from "../Icons";
import {
  SectionBlock,
  TypeBadge,
  documentKind,
  formatDate,
  formatSize,
  secondaryButton,
} from "./shared";
import type { DocFilter, KnowledgeDocumentsState } from "./useKnowledgeDocuments";

/**
 * Dokumente hochladen, suchen, lesen und löschen. Die Logik dazu steht in useKnowledgeDocuments.
 */
export function DocumentsPage({ docs }: { docs: KnowledgeDocumentsState }) {
  const { t, locale } = useT();
  const docFilters: { key: DocFilter; label: string }[] = [
    { key: "all", label: t("knowledge.documents.filter.all") },
    { key: "pdf", label: "PDF" },
    { key: "docx", label: "Word" },
    { key: "text", label: "Text" },
  ];
  const {
    documents,
    documentsLoading,
    documentsError,
    uploads,
    uploading,
    openText,
    texts,
    docQuery,
    setDocQuery,
    docFilter,
    setDocFilter,
    filteredDocuments,
    filePicker,
    uploadFiles,
    toggleText,
    removeDocument,
  } = docs;

  return (
    <SectionBlock label={t("knowledge.nav.documents")}>
      <div className="space-y-3">
        <div
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void uploadFiles(Array.from(event.dataTransfer.files));
          }}
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-stroke bg-pane px-3 py-2"
        >
          <p className="text-xs text-fg-muted">{t("knowledge.documents.dropHint")}</p>
          <button
            type="button"
            onClick={() => filePicker.current?.click()}
            disabled={uploading}
            className={secondaryButton}
          >
            {uploading ? t("knowledge.shared.loading") : t("knowledge.documents.chooseFiles")}
          </button>
        </div>

        {uploads.length > 0 && (
          <ul className="space-y-1">
            {uploads.map((task) => (
              <li key={task.key} className="flex items-center gap-2 text-sm text-fg-muted">
                <span className="min-w-0 truncate">{task.name}</span>
                <span
                  className={
                    task.error ? "text-danger" : "text-fg-muted"
                  }
                >
                  {task.error
                    ? t("knowledge.documents.failed", { error: task.error })
                    : t("knowledge.documents.uploading")}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[12rem] flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-fg-muted" />
              <input
                value={docQuery}
                onChange={(event) => setDocQuery(event.target.value)}
                placeholder={t("knowledge.documents.search")}
                aria-label={t("knowledge.documents.search")}
                className="w-full rounded-lg border border-stroke bg-field py-1.5 pr-3 pl-8 text-sm focus-field"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {docFilters.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => setDocFilter(entry.key)}
                  aria-pressed={docFilter === entry.key}
                  className={`rounded-full px-2.5 py-1 text-xs ${
                    docFilter === entry.key
                      ? "bg-active text-fg"
                      : "text-fg-muted hover:bg-hover hover:text-fg"
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </div>
          {documents && (
            <p className="text-xs text-fg-muted">
              {t(
                filteredDocuments.length === 1
                  ? "knowledge.documents.count.one"
                  : "knowledge.documents.count.other",
                { count: filteredDocuments.length },
              )}
            </p>
          )}
        </div>

        {documentsError && (
          <p className="text-sm text-danger">{documentsError}</p>
        )}
        {documentsLoading && !documents && (
          <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
        )}
        {documents?.length === 0 && (
          <p className="text-sm text-fg-muted">{t("knowledge.documents.empty")}</p>
        )}
        {documents && documents.length > 0 && filteredDocuments.length === 0 && (
          <p className="text-sm text-fg-muted">{t("knowledge.documents.noneFound")}</p>
        )}
        {filteredDocuments.length > 0 && (
          <ul className="divide-y divide-stroke overflow-hidden rounded-xl border border-stroke">
            {filteredDocuments.map((doc) => {
              const expanded = openText === doc.id;
              const textState = texts[doc.id];
              return (
                <li key={doc.id}>
                  <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <TypeBadge kind={documentKind(doc.name)} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{doc.name}</p>
                      <p className="text-xs text-fg-muted">
                        {formatSize(doc.size, locale)} · {formatDate(doc.uploaded_at, locale)}
                        {doc.pages
                          ? ` · ${t(
                              doc.pages === 1
                                ? "knowledge.shared.pages.one"
                                : "knowledge.shared.pages.other",
                              { count: doc.pages },
                            )}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-sm">
                      <button
                        type="button"
                        onClick={() => void toggleText(doc)}
                        aria-expanded={expanded}
                        className="text-fg-muted hover:text-fg"
                      >
                        {expanded
                          ? t("knowledge.documents.hideText")
                          : t("knowledge.documents.showText")}
                      </button>
                      <a
                        href={api.knowledgeDocumentFileUrl(doc.id)}
                        download={doc.name}
                        className="text-fg-muted hover:text-fg"
                      >
                        {t("knowledge.documents.download")}
                      </a>
                      <button
                        type="button"
                        onClick={() => void removeDocument(doc)}
                        aria-label={t("knowledge.documents.deleteAria", { name: doc.name })}
                        className="text-fg-muted hover:text-danger"
                      >
                        {t("knowledge.documents.delete")}
                      </button>
                    </div>
                  </div>
                  {expanded && (
                    <div className="border-t border-stroke bg-pane px-4 py-3">
                      {textState?.content !== undefined ? (
                        <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed">
                          {textState.content}
                        </pre>
                      ) : textState?.error ? (
                        <p className="text-sm text-danger">
                          {textState.error}
                        </p>
                      ) : (
                        <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SectionBlock>
  );
}
