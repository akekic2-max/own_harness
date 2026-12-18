"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type KnowledgeDocument } from "@/lib/api";
import { BrandHub } from "./BrandHub";
import {
  KnowledgeOverview,
  TypeBadge,
  documentKind,
  formatDate,
  formatSize,
} from "./KnowledgeOverview";
import { CloseIcon, SearchIcon } from "./Icons";

type Tab = "overview" | "brand" | "rules" | "documents";
type HintState = { text: string; error: boolean } | null;
type UploadTask = { key: number; name: string; error: string | null };
type DocFilter = "all" | "pdf" | "docx" | "text";

const TABS: { key: Tab; label: string }[] = [
  { key: "overview", label: "Übersicht" },
  { key: "brand", label: "Marke" },
  { key: "rules", label: "Regeln" },
  { key: "documents", label: "Dokumente" },
];

const DOC_FILTERS: { key: DocFilter; label: string }[] = [
  { key: "all", label: "Alle" },
  { key: "pdf", label: "PDF" },
  { key: "docx", label: "Word" },
  { key: "text", label: "Text" },
];

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

function matchesFilter(doc: KnowledgeDocument, filter: DocFilter): boolean {
  if (filter === "all") return true;
  const kind = documentKind(doc.name);
  if (filter === "text") return kind === "txt" || kind === "md";
  return kind === filter;
}

export function KnowledgeWindow({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [overviewRefresh, setOverviewRefresh] = useState(0);

  const [rules, setRules] = useState("");
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesSaving, setRulesSaving] = useState(false);
  const [rulesHint, setRulesHint] = useState<HintState>(null);

  const [documents, setDocuments] = useState<KnowledgeDocument[] | null>(null);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [uploading, setUploading] = useState(false);
  const [openText, setOpenText] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, { content?: string; error?: string }>>({});
  const [docQuery, setDocQuery] = useState("");
  const [docFilter, setDocFilter] = useState<DocFilter>("all");

  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const filePicker = useRef<HTMLInputElement>(null);
  const uploadCounter = useRef(0);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    if (tab !== "rules") return;
    let active = true;
    setRulesLoading(true);
    api
      .knowledgeRules()
      .then((data) => {
        if (!active) return;
        setRules(data.content);
        setRulesHint(null);
      })
      .catch((error: unknown) => {
        if (active) setRulesHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setRulesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab]);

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
  }, []);

  useEffect(() => {
    if (tab === "documents") void loadDocuments();
  }, [tab, loadDocuments]);

  async function saveRules() {
    setRulesSaving(true);
    setRulesHint(null);
    try {
      await api.saveKnowledgeRules(rules);
      setRulesHint({ text: "Gespeichert.", error: false });
      setOverviewRefresh((value) => value + 1);
    } catch (error) {
      setRulesHint({ text: (error as Error).message, error: true });
    } finally {
      setRulesSaving(false);
    }
  }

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
        setOverviewRefresh((value) => value + 1);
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

  function chooseFiles(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = "";
    void uploadFiles(files);
  }

  function uploadFromOverview() {
    setTab("documents");
    filePicker.current?.click();
  }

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
    if (!window.confirm(`Dokument „${doc.name}“ löschen?`)) return;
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
      setOverviewRefresh((value) => value + 1);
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

  const bannerGradient =
    "linear-gradient(120deg, color-mix(in srgb, var(--accent) 28%, black) 0%, color-mix(in srgb, var(--accent) 12%, black) 60%, color-mix(in srgb, var(--accent) 22%, black) 100%)";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wissen & Marke"
      className="fixed inset-0 z-40 overflow-y-auto bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label="Schließen"
          title="Schließen"
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-chrome/70 text-fg hover:bg-chrome"
        >
          <CloseIcon />
        </button>
      </div>

      <input
        ref={filePicker}
        type="file"
        multiple
        accept=".pdf,.docx,.txt,.md"
        hidden
        onChange={chooseFiles}
      />

      <div
        className={`relative z-10 mx-auto w-full px-6 pb-16 ${
          tab === "brand"
            ? "max-w-[80rem]"
            : tab === "overview"
              ? "max-w-[64rem]"
              : "max-w-[56rem]"
        }`}
      >
        <h1 className="mt-3 text-2xl font-semibold">Wissen & Marke</h1>
        <p className="mt-1 text-sm text-fg-muted">Gilt für alle Bots · vom Team gepflegt</p>

        <div className="mt-6 flex items-center gap-1">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              className={`rounded-full px-3 py-1 text-sm ${
                tab === entry.key ? "bg-active text-fg" : "text-fg-muted hover:text-fg"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="mt-6 space-y-6">
          {tab === "overview" && (
            <KnowledgeOverview
              refreshKey={overviewRefresh}
              onEditRules={() => setTab("rules")}
              onOpenDocuments={() => setTab("documents")}
              onUploadDocument={uploadFromOverview}
              onOpenBrand={() => setTab("brand")}
            />
          )}

          {tab === "brand" && (
            <BrandHub refreshKey={overviewRefresh} onUploadDocument={uploadFromOverview} />
          )}

          {tab === "rules" && (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
              <Section label="Unternehmensregeln">
                <div className="space-y-3">
                  <p className="text-sm text-fg-muted">
                    Feste Regeln, die jeder Agent bei jedem Gespräch beachtet, z. B. Tonalität,
                    No-Gos, Freigaben. Agents können sie nicht ändern.
                  </p>
                  <textarea
                    value={rules}
                    onChange={(event) => setRules(event.target.value)}
                    rows={14}
                    disabled={rulesLoading}
                    aria-label="Unternehmensregeln"
                    spellCheck={false}
                    className="min-h-[45vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
                  />
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void saveRules()}
                      disabled={rulesSaving || rulesLoading}
                      className={primaryButton}
                    >
                      {rulesSaving ? "Speichert …" : "Speichern"}
                    </button>
                    <StatusText hint={rulesHint} />
                  </div>
                </div>
              </Section>

              <aside className="h-fit rounded-2xl border border-stroke bg-card p-4 lg:mt-7">
                <h2 className="text-sm font-medium">So schreibst du gute Regeln</h2>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-fg-muted">
                  <li>Kurze Stichpunkte</li>
                  <li>Eine Regel pro Zeile</li>
                  <li>Konkret statt allgemein</li>
                </ul>
              </aside>
            </div>
          )}

          {tab === "documents" && (
            <Section label="Dokumente">
              <div className="space-y-3">
                <div
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    void uploadFiles(Array.from(event.dataTransfer.files));
                  }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-stroke bg-pane px-3 py-2"
                >
                  <p className="text-xs text-fg-muted">
                    PDF, DOCX, TXT oder MD hierher ziehen (max. 20 MB)
                  </p>
                  <button
                    type="button"
                    onClick={() => filePicker.current?.click()}
                    disabled={uploading}
                    className={secondaryButton}
                  >
                    {uploading ? "Lädt …" : "Dateien wählen"}
                  </button>
                </div>

                {uploads.length > 0 && (
                  <ul className="space-y-1">
                    {uploads.map((task) => (
                      <li key={task.key} className="flex items-center gap-2 text-sm text-fg-muted">
                        <span className="min-w-0 truncate">{task.name}</span>
                        <span
                          className={
                            task.error ? "text-red-600 dark:text-red-400" : "text-fg-muted"
                          }
                        >
                          {task.error ? `Fehlgeschlagen: ${task.error}` : "Wird hochgeladen …"}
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
                        placeholder="Dokumente durchsuchen"
                        aria-label="Dokumente durchsuchen"
                        className="w-full rounded-lg border border-stroke bg-pane py-1.5 pr-3 pl-8 text-sm outline-none focus:border-fg-muted"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {DOC_FILTERS.map((entry) => (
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
                      {filteredDocuments.length}{" "}
                      {filteredDocuments.length === 1 ? "Dokument" : "Dokumente"}
                    </p>
                  )}
                </div>

                {documentsError && (
                  <p className="text-sm text-red-600 dark:text-red-400">{documentsError}</p>
                )}
                {documentsLoading && !documents && (
                  <p className="text-sm text-fg-muted">Lädt …</p>
                )}
                {documents?.length === 0 && (
                  <p className="text-sm text-fg-muted">Noch keine Dokumente.</p>
                )}
                {documents && documents.length > 0 && filteredDocuments.length === 0 && (
                  <p className="text-sm text-fg-muted">Keine Dokumente gefunden.</p>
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
                                {formatSize(doc.size)} · {formatDate(doc.uploaded_at)}
                                {doc.pages
                                  ? ` · ${doc.pages} ${doc.pages === 1 ? "Seite" : "Seiten"}`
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
                                {expanded ? "Text ausblenden" : "Text ansehen"}
                              </button>
                              <a
                                href={api.knowledgeDocumentFileUrl(doc.id)}
                                download={doc.name}
                                className="text-fg-muted hover:text-fg"
                              >
                                Herunterladen
                              </a>
                              <button
                                type="button"
                                onClick={() => void removeDocument(doc)}
                                aria-label={`Dokument „${doc.name}“ löschen`}
                                className="text-fg-muted hover:text-red-600 dark:hover:text-red-400"
                              >
                                Löschen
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
                                <p className="text-sm text-red-600 dark:text-red-400">
                                  {textState.error}
                                </p>
                              ) : (
                                <p className="text-sm text-fg-muted">Lädt …</p>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({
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

function StatusText({ hint }: { hint: HintState }) {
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
