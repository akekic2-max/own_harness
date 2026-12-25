"use client";

import { useCallback, useState } from "react";
import { api, type KnowledgeDocument } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { formatGoalRelative } from "../goals/format";
import { DocumentFilters } from "./DocumentFilters";
import { ListRow, ListSection } from "./ListSection";
import { TypeTile, formatSize } from "./shared";
import type { KnowledgeDocumentsState, UploadTask } from "./useKnowledgeDocuments";
import { useLoaded } from "./useLoaded";

/** Ab so vielen Dokumenten lohnen sich Suche und Filter. */
const SEARCH_FROM = 6;

/** Upload, find, read and delete documents. The logic is in useKnowledgeDocuments. */
export function DocumentsPage({ docs }: { docs: KnowledgeDocumentsState }) {
  const { t, locale } = useT();
  const [dragging, setDragging] = useState(false);
  const { documents, uploading } = docs;
  const searching = docs.docQuery !== "" || docs.docFilter !== "all";

  const upload = (
    <button
      type="button"
      onClick={() => docs.filePicker.current?.click()}
      disabled={uploading}
      className={`${documents?.length === 0 ? "btn-primary" : "btn-secondary"} shrink-0`}
    >
      {uploading ? t("knowledge.documents.uploading") : t("knowledge.documents.add")}
    </button>
  );

  return (
    // Dateien darf man überall auf der Seite fallen lassen.
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void docs.uploadFiles(Array.from(event.dataTransfer.files));
      }}
      className={`min-h-[45vh] rounded-2xl outline-offset-8 ${
        dragging ? "outline-2 outline-stroke-strong outline-dashed" : ""
      }`}
    >
      {documents?.length === 0 && !docs.documentsError ? (
        <>
          <EmptyHint title={t("knowledge.documents.emptyTitle")} text={t("knowledge.documents.empty")}>
            {upload}
          </EmptyHint>
          <Uploads uploads={docs.uploads} />
        </>
      ) : (
        <ListSection
          title={t("knowledge.nav.documents")}
          hint={t("knowledge.documents.description")}
          action={upload}
          tools={
            <>
              <Uploads uploads={docs.uploads} />
              {((documents?.length ?? 0) >= SEARCH_FROM || searching) && <DocumentFilters docs={docs} />}
            </>
          }
          items={documents && docs.filteredDocuments}
          error={docs.documentsError}
          onRetry={() => void docs.loadDocuments()}
          empty={t("knowledge.documents.noneFound")}
          firstRows={10}
        >
          {(doc) => (
            <ListRow
              key={doc.id}
              icon={<TypeTile name={doc.name} />}
              title={doc.name}
              line={[
                formatSize(doc.size, locale),
                doc.pages &&
                  t(doc.pages === 1 ? "knowledge.shared.pages.one" : "knowledge.shared.pages.other", {
                    count: doc.pages,
                  }),
              ]
                .filter(Boolean)
                .join(" · ")}
              meta={formatGoalRelative(doc.uploaded_at, locale)}
            >
              {() => <DocumentDetails doc={doc} onDelete={() => void docs.removeDocument(doc)} />}
            </ListRow>
          )}
        </ListSection>
      )}
    </div>
  );
}

/** Dateien, die gerade hochladen oder nicht angenommen wurden. */
function Uploads({ uploads }: { uploads: UploadTask[] }) {
  const { t } = useT();
  if (uploads.length === 0) return null;
  return (
    <ul className="mt-3 space-y-1 text-sm" role="status">
      {uploads.map((task) => (
        <li key={task.key} className="wrap-anywhere">
          <span className="font-medium">{task.name}</span>{" "}
          <span className={task.error ? "text-danger" : "text-fg-muted"}>
            {task.error
              ? t("knowledge.documents.failed", { error: task.error })
              : t("knowledge.documents.uploading")}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What the bots read in this document. It loads only when the row opens. */
function DocumentDetails({ doc, onDelete }: { doc: KnowledgeDocument; onDelete: () => void }) {
  const { t } = useT();
  const { is_admin: canDelete } = useMe();
  const load = useCallback(() => api.knowledgeDocumentText(doc.id), [doc.id]);
  const { data, error } = useLoaded(load, 0);
  return (
    <>
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : (
        <div className="max-h-80 max-w-[46rem] overflow-auto rounded-xl border border-stroke px-4 py-3 text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
          {/* Der Dateiname am Anfang steht schon in der Zeile darüber. */}
          {data ? data.content.replace(/^# .*\n+/, "") : t("knowledge.shared.loading")}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={api.knowledgeDocumentFileUrl(doc.id)} download={doc.name} className="btn-secondary">
          {t("knowledge.documents.download")}
        </a>
        {canDelete && (
          <button type="button" onClick={onDelete} className="btn-secondary">
            {t("knowledge.documents.delete")}
          </button>
        )}
      </div>
    </>
  );
}
