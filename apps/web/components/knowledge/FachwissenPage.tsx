"use client";

import { useEffect, useState } from "react";
import { api, type FachwissenEntry } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Markdown } from "../Markdown";
import { ErrorCard, formatDateTime } from "./shared";

type FileState = { content?: string; error?: string };

/** Dateiname ohne .md – so adressiert die API eine Fachwissen-Seite. */
function topicName(entry: FachwissenEntry): string {
  const file = entry.path.split(/[\\/]/).pop() ?? entry.path;
  return file.replace(/\.md$/i, "");
}

/** Titel des Themas, sonst der Name seiner Datei. */
function topicTitle(entry: FachwissenEntry): string {
  return entry.title.trim() !== "" ? entry.title : topicName(entry);
}

/**
 * Was die Bots gelernt haben, links nach Themen und rechts der Text. Nur zum Lesen, gepflegt wird
 * es vom Curator.
 */
export function FachwissenPage({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t, locale, language } = useT();
  const [entries, setEntries] = useState<FachwissenEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, FileState>>({});

  useEffect(() => {
    let active = true;
    setError(null);
    api
      .fachwissen()
      .then((data) => {
        if (!active) return;
        setEntries(data);
        setFiles({});
        setSelected((current) =>
          current && data.some((entry) => entry.path === current)
            ? current
            : (data[0]?.path ?? null),
        );
      })
      .catch((failure: unknown) => {
        if (active) setError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [attempt, refreshKey, language]);

  const selectedEntry = entries?.find((entry) => entry.path === selected) ?? null;

  // Den Text erst beim Öffnen laden und dann behalten.
  useEffect(() => {
    if (!selectedEntry) return;
    const path = selectedEntry.path;
    if (files[path]?.content !== undefined) return;
    let active = true;
    setFiles((current) => (current[path] ? current : { ...current, [path]: {} }));
    api
      .fachwissenFile(topicName(selectedEntry))
      .then((data) => {
        if (active) setFiles((current) => ({ ...current, [path]: { content: data.content } }));
      })
      .catch((failure: unknown) => {
        if (active) {
          setFiles((current) => ({
            ...current,
            [path]: { error: (failure as Error).message },
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [selectedEntry]);

  if (error) {
    return (
      <ErrorCard onRetry={() => setAttempt((value) => value + 1)}>
        {t("knowledge.fachwissen.loadError", { error })}
      </ErrorCard>
    );
  }

  const fileState = selectedEntry ? files[selectedEntry.path] : undefined;

  return (
    <div>
      <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.description")}</p>

      <div className="mt-4">
        {entries === null ? (
          <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.empty")}</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
            <ul className="divide-y divide-stroke overflow-hidden rounded-xl border border-stroke bg-card lg:max-h-[70vh] lg:overflow-y-auto">
              {entries.map((entry) => {
                const active = entry.path === selected;
                return (
                  <li key={entry.path}>
                    <button
                      type="button"
                      onClick={() => setSelected(entry.path)}
                      aria-current={active ? "true" : undefined}
                      className={`block w-full px-3 py-2.5 text-left ${
                        active ? "bg-active" : "hover:bg-hover"
                      }`}
                    >
                      <span className="block truncate text-sm font-medium">
                        {topicTitle(entry)}
                      </span>
                      <span className="mt-0.5 block text-xs text-fg-muted">
                        {t("knowledge.fachwissen.updated", {
                          date: formatDateTime(entry.updated_at, locale),
                        })}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <article className="min-w-0 rounded-2xl border border-stroke bg-card px-5 py-4">
              {selectedEntry ? (
                fileState?.content !== undefined ? (
                  fileState.content.trim() === "" ? (
                    <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.emptyPage")}</p>
                  ) : (
                    <Markdown text={fileState.content} />
                  )
                ) : fileState?.error ? (
                  <p className="text-sm text-danger">{fileState.error}</p>
                ) : (
                  <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
                )
              ) : (
                <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.selectTopic")}</p>
              )}
            </article>
          </div>
        )}
      </div>
    </div>
  );
}
