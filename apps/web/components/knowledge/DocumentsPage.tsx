"use client";

import { useCallback, useState } from "react";
import { api, type KnowledgeDocument } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { fileParts, formatSize } from "@/lib/files";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { ListRow } from "../ListRow";
import { FileIcon, UploadIcon } from "../Icons";
import { iconBox } from "../ui";
import { DocumentFilters } from "./DocumentFilters";
import { ListSection } from "./ListSection";
import { documentKind, type PageHead } from "./shared";
import type { KnowledgeDocumentsState, UploadTask } from "./useKnowledgeDocuments";
import { useLoaded } from "./useLoaded";

/** Ab so vielen Dokumenten lohnt sich die Auswahl nach Art. */
const FILTER_FROM = 6;

/** Upload, find, read and delete documents. The logic is in useKnowledgeDocuments. */
export function DocumentsPage({ head, docs }: { head: PageHead; docs: KnowledgeDocumentsState }) {
  const { t, locale } = useT();
  const [dragging, setDragging] = useState(false);
  const { documents, uploading } = docs;
  const count = documents?.length ?? 0;
  const empty = documents !== null && count === 0 && !docs.documentsError;

  /** Art und Umfang, zum Beispiel „PDF, 24 Seiten“. Ohne Seitenzahl steht dort die Größe. */
  function describe(doc: KnowledgeDocument): string {
    const pages =
      doc.pages &&
      t(doc.pages === 1 ? "knowledge.shared.pages.one" : "knowledge.shared.pages.other", { count: doc.pages });
    return [documentKind(doc.name)?.toUpperCase(), pages || formatSize(doc.size, locale)]
      .filter(Boolean)
      .join(", ");
  }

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
      className="flex-1"
    >
      {head(
        <button
          type="button"
          onClick={() => docs.filePicker.current?.click()}
          disabled={uploading}
          className="btn-primary btn-large inline-flex items-center gap-1.5"
        >
          <UploadIcon className="h-4.5 w-4.5" />
          {uploading ? t("knowledge.documents.uploading") : t("knowledge.documents.add")}
        </button>,
      )}
      <Uploads uploads={docs.uploads} />
      {empty ? (
        <EmptyHint title={t("knowledge.documents.emptyTitle")} text={t("knowledge.documents.empty")} />
      ) : (
        <>
          <DocumentFilters docs={docs} withTypes={count >= FILTER_FROM || docs.docFilter !== "all"} />
          <ListSection
            items={documents && docs.filteredDocuments}
            error={docs.documentsError}
            onRetry={() => void docs.loadDocuments()}
            empty={t("knowledge.documents.noneFound")}
            firstRows={10}
          >
            {(doc) => (
              <ListRow
                key={doc.id}
                icon={
                  <span className={iconBox}>
                    <FileIcon />
                  </span>
                }
                title={fileParts(doc.name).title}
                line={describe(doc)}
                meta={formatDay(doc.uploaded_at, locale)}
              >
                {() => <DocumentDetails doc={doc} onDelete={() => void docs.removeDocument(doc)} />}
              </ListRow>
            )}
          </ListSection>
        </>
      )}
      {/* Zeigt, dass man Dateien hineinziehen kann. Auf dem Handy geht das nicht. */}
      <div
        className={`mt-4.5 flex h-32.5 flex-col items-center justify-center rounded-3xl bg-card text-center max-md:hidden ${
          dragging ? "outline-2 -outline-offset-2 outline-fg outline-dashed" : ""
        }`}
      >
        <p className="text-row font-bold">{t("knowledge.documents.drop")}</p>
        <p className="text-fg-muted">{t("knowledge.documents.formats")}</p>
      </div>
    </div>
  );
}

/** Dateien, die gerade hochladen oder nicht angenommen wurden. */
function Uploads({ uploads }: { uploads: UploadTask[] }) {
  const { t } = useT();
  if (uploads.length === 0) return null;
  return (
    <ul className="mb-3 space-y-1 text-sm" role="status">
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
