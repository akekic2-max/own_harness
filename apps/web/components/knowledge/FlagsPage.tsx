"use client";

import { useEffect, useState } from "react";
import { api, type Flag, type FlagKind, type FlagStatus } from "@/lib/api";
import { ErrorCard, formatDateTime } from "./shared";

const FILTERS: { key: FlagStatus; label: string }[] = [
  { key: "offen", label: "Offen" },
  { key: "erledigt", label: "Erledigt" },
  { key: "verworfen", label: "Verworfen" },
];

const KIND_LABEL: Record<FlagKind, string> = {
  fehlt: "Fehlt",
  falsch: "Falsch",
  widerspruch: "Widerspruch",
};

const KIND_BADGE: Record<FlagKind, string> = {
  fehlt: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  falsch: "bg-red-500/15 text-red-600 dark:text-red-400",
  widerspruch: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
};

const EMPTY_TEXT: Record<FlagStatus, string> = {
  offen: "Keine offenen Meldungen.",
  erledigt: "Keine erledigten Meldungen.",
  verworfen: "Keine verworfenen Meldungen.",
};

function KindBadge({ kind }: { kind: FlagKind }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${KIND_BADGE[kind]}`}
    >
      {KIND_LABEL[kind]}
    </span>
  );
}

export function FlagsPage({ onChanged }: { onChanged: () => void }) {
  const [status, setStatus] = useState<FlagStatus>("offen");
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<{ id: number; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    setFlags(null);
    setError(null);
    setActionError(null);
    api
      .knowledgeFlags(status)
      .then((data) => {
        if (active) setFlags(data);
      })
      .catch((failure: unknown) => {
        if (active) setError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [status, attempt]);

  async function changeStatus(flag: Flag, next: "verworfen" | "offen") {
    setPendingId(flag.id);
    setActionError(null);
    try {
      await api.updateFlag(flag.id, next);
      setFlags((current) =>
        current ? current.filter((entry) => entry.id !== flag.id) : current,
      );
      onChanged();
    } catch (failure: unknown) {
      setActionError({ id: flag.id, text: (failure as Error).message });
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {FILTERS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setStatus(entry.key)}
              aria-pressed={status === entry.key}
              className={`rounded-full px-2.5 py-1 text-xs ${
                status === entry.key
                  ? "bg-active text-fg"
                  : "text-fg-muted hover:bg-hover hover:text-fg"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {flags && (
          <p className="text-xs text-fg-muted">
            {flags.length} {flags.length === 1 ? "Meldung" : "Meldungen"}
          </p>
        )}
      </div>

      <div className="mt-3">
        {error ? (
          <ErrorCard onRetry={() => setAttempt((value) => value + 1)}>
            Die Meldungen konnten nicht geladen werden. {error}
          </ErrorCard>
        ) : flags === null ? (
          <p className="text-sm text-fg-muted">Lädt …</p>
        ) : flags.length === 0 ? (
          <p className="text-sm text-fg-muted">{EMPTY_TEXT[status]}</p>
        ) : (
          <ul className="divide-y divide-stroke overflow-hidden rounded-2xl border border-stroke bg-card">
            {flags.map((flag) => (
              <li key={flag.id} className="px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <KindBadge kind={flag.kind} />
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">{flag.topic}</p>
                  <span className="shrink-0 text-xs text-fg-muted">
                    {flag.agent_name} · {formatDateTime(flag.created_at)}
                  </span>
                </div>

                <p className="mt-2 text-sm break-words whitespace-pre-wrap">
                  {flag.description}
                </p>

                {flag.suggestion && (
                  <div className="mt-2.5">
                    <p className="text-xs font-medium text-fg-muted">Vorschlag</p>
                    <p className="mt-0.5 text-sm break-words whitespace-pre-wrap">
                      {flag.suggestion}
                    </p>
                  </div>
                )}

                {flag.source && (
                  <p className="mt-2 text-xs break-words text-fg-muted">Quelle: {flag.source}</p>
                )}

                {flag.status !== "offen" && flag.curator_note && (
                  <div className="mt-2.5 border-l-2 border-stroke pl-3">
                    <p className="text-xs font-medium text-fg-muted">Notiz des Curators</p>
                    <p className="mt-0.5 text-sm break-words whitespace-pre-wrap">
                      {flag.curator_note}
                    </p>
                  </div>
                )}

                {(flag.status === "offen" || flag.status === "verworfen") && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-3">
                    {flag.status === "offen" && (
                      <button
                        type="button"
                        onClick={() => void changeStatus(flag, "verworfen")}
                        disabled={pendingId === flag.id}
                        className="text-sm text-fg-muted hover:text-red-600 disabled:opacity-50 dark:hover:text-red-400"
                      >
                        {pendingId === flag.id ? "Wird verworfen …" : "Verwerfen"}
                      </button>
                    )}
                    {flag.status === "verworfen" && (
                      <button
                        type="button"
                        onClick={() => void changeStatus(flag, "offen")}
                        disabled={pendingId === flag.id}
                        className="text-sm text-fg-muted hover:text-fg disabled:opacity-50"
                      >
                        {pendingId === flag.id ? "Wird geöffnet …" : "Wieder öffnen"}
                      </button>
                    )}
                    {actionError?.id === flag.id && (
                      <span className="text-xs text-red-600 dark:text-red-400" role="alert">
                        {actionError.text}
                      </span>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
