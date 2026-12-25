"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type KnowledgeDocument } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { documentKind } from "./shared";

export type UploadTask = { key: number; name: string; error: string | null };
export type DocFilter = "all" | "pdf" | "docx" | "text";
export type DocumentTextState = { content?: string; error?: string };

/** „Text“ fasst TXT und MD zusammen. */
function matchesFilter(doc: KnowledgeDocument, filter: DocFilter): boolean {
  if (filter === "all") return true;
  const kind = documentKind(doc.name);
  if (filter === "text") return kind === "txt" || kind === "md";
  return kind === filter;
}

export function useKnowledgeDocuments({ active }: { active: boolean }) {
  const { t, language } = useT();
  const [documents, setDocuments] = useState<KnowledgeDocument[] | null>(null);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [uploading, setUploading] = useState(false);
  const [openText, setOpenText] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, DocumentTextState>>({});
  const [docQuery, setDocQuery] = useState("");
  const [docFilter, setDocFilter] = useState<DocFilter>("all");
  const filePicker = useRef<HTMLInputElement>(null);
  const uploadCounter = useRef(0);

  const loadDocuments = useCallback(async () => {
    setDocumentsLoading(true);
    try {
      setDocuments(await api.knowledgeDocuments());
      setDocumentsError(null);
    } catch (error) {
      setDocumentsError((error as Error).message);
    } finally {
      setDocumentsLoading(false);
    }
  }, [language]);

  useEffect(() => {
    if (active) void loadDocuments();
  }, [active, loadDocuments]);

  // Lädt Dateien nacheinander hoch. Eine fehlerhafte bleibt mit ihrer Meldung stehen, die anderen
  // laufen weiter.
  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    for (const file of files) {
      uploadCounter.current += 1;
      const key = uploadCounter.current;
      setUploads((current) => [...current, { key, name: file.name, error: null }]);
      try {
        await api.uploadKnowledgeDocument(file);
        setUploads((current) => current.filter((task) => task.key !== key));
        await loadDocuments();
      } catch (error) {
        setUploads((current) =>
          current.map((task) =>
            task.key === key ? { ...task, error: (error as Error).message } : task,
          ),
        );
      }
    }
    setUploading(false);
  }

  // Das Feld wird geleert, damit man dieselbe Datei noch einmal wählen kann.
  function chooseFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = "";
    void uploadFiles(files);
  }

  // Klappt den Text eines Dokuments auf oder zu. Geladen wird er nur beim ersten Mal.
  async function toggleText(doc: KnowledgeDocument) {
    if (openText === doc.id) {
      setOpenText(null);
      return;
    }
    setOpenText(doc.id);
    if (texts[doc.id]?.content !== undefined) return;
    setTexts((current) => ({ ...current, [doc.id]: {} }));
    try {
      const data = await api.knowledgeDocumentText(doc.id);
      setTexts((current) => ({ ...current, [doc.id]: { content: data.content } }));
    } catch (error) {
      setTexts((current) => ({
        ...current,
        [doc.id]: { error: (error as Error).message },
      }));
    }
  }

  async function removeDocument(doc: KnowledgeDocument) {
    if (!window.confirm(t("knowledge.documents.deleteConfirm", { name: doc.name }))) return;
    setDocumentsError(null);
    try {
      await api.deleteKnowledgeDocument(doc.id);
      if (openText === doc.id) setOpenText(null);
      setTexts((current) => {
        const next = { ...current };
        delete next[doc.id];
        return next;
      });
      await loadDocuments();
    } catch (error) {
      setDocumentsError((error as Error).message);
    }
  }

  const query = docQuery.trim().toLowerCase();
  const filteredDocuments = (documents ?? []).filter(
    (doc) =>
      matchesFilter(doc, docFilter) &&
      (query === "" || doc.name.toLowerCase().includes(query)),
  );

  return {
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
    chooseFiles,
    uploadFiles,
    toggleText,
    removeDocument,
  };
}

export type KnowledgeDocumentsState = ReturnType<typeof useKnowledgeDocuments>;
