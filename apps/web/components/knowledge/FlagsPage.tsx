"use client";

import { useEffect, useState } from "react";
import { api, type Flag, type FlagKind, type FlagStatus } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ErrorCard, formatDateTime } from "./shared";

/**
 * Die Schlüssel sind die Werte aus der Datenbank und deshalb Deutsch. Angezeigt werden
 * Übersetzungen.
 */
const FILTERS: { key: FlagStatus; labelKey: MessageKey }[] = [
  { key: "offen", labelKey: "knowledge.flags.filter.open" },
  { key: "erledigt", labelKey: "knowledge.flags.filter.done" },
  { key: "verworfen", labelKey: "knowledge.flags.filter.discarded" },
];

const KIND_LABEL_KEY: Record<FlagKind, MessageKey> = {
  fehlt: "knowledge.flags.kind.missing",
  falsch: "knowledge.flags.kind.wrong",
  widerspruch: "knowledge.flags.kind.contradiction",
};

const KIND_BADGE: Record<FlagKind, string> = {
  fehlt: "bg-warning/15 text-warning",
  falsch: "bg-danger/15 text-danger",
  widerspruch: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
};

const EMPTY_TEXT_KEY: Record<FlagStatus, MessageKey> = {
  offen: "knowledge.flags.empty.open",
  erledigt: "knowledge.flags.empty.done",
  verworfen: "knowledge.flags.empty.discarded",
};

/** Kleines Schild: fehlt, falsch oder widersprüchlich. */
function KindBadge({ kind }: { kind: FlagKind }) {
  const { t } = useT();
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-2xs font-semibold tracking-wide uppercase ${KIND_BADGE[kind]}`}
    >
      {t(KIND_LABEL_KEY[kind])}
    </span>
  );
}

/**
 * Meldungen der Bots über Lücken und Fehler im Wissen. Der Admin kann sie verwerfen und wieder
 * öffnen.
 */
export function FlagsPage({
  refreshKey,
  onChanged,
}: {
  refreshKey: number;
  onChanged: () => void;
}) {
  const { t, locale, language } = useT();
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
  }, [status, attempt, refreshKey, language]);

  // Danach passt die Meldung nicht mehr zum Filter und verschwindet aus der Liste.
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
              {t(entry.labelKey)}
            </button>
          ))}
        </div>
        {flags && (
          <p className="text-xs text-fg-muted">
            {t(
              flags.length === 1 ? "knowledge.flags.count.one" : "knowledge.flags.count.other",
              { count: flags.length },
            )}
          </p>
        )}
      </div>

      <div className="mt-3">
        {error ? (
          <ErrorCard onRetry={() => setAttempt((value) => value + 1)}>
            {t("knowledge.flags.loadError", { error })}
          </ErrorCard>
        ) : flags === null ? (
          <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
        ) : flags.length === 0 ? (
          <p className="text-sm text-fg-muted">{t(EMPTY_TEXT_KEY[status])}</p>
        ) : (
          <ul className="divide-y divide-stroke overflow-hidden rounded-2xl border border-stroke bg-card">
            {flags.map((flag) => (
              <li key={flag.id} className="px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <KindBadge kind={flag.kind} />
                  <p className="min-w-0 flex-1 truncate text-sm font-medium">{flag.topic}</p>
                  <span className="shrink-0 text-xs text-fg-muted">
                    {flag.agent_name} · {formatDateTime(flag.created_at, locale)}
                  </span>
                </div>

                <p className="mt-2 text-sm break-words whitespace-pre-wrap">
                  {flag.description}
                </p>

                {flag.suggestion && (
                  <div className="mt-2.5">
                    <p className="text-xs font-medium text-fg-muted">
                      {t("knowledge.flags.suggestion")}
                    </p>
                    <p className="mt-0.5 text-sm break-words whitespace-pre-wrap">
                      {flag.suggestion}
                    </p>
                  </div>
                )}

                {flag.source && (
                  <p className="mt-2 text-xs break-words text-fg-muted">
                    {t("knowledge.shared.source", { source: flag.source })}
                  </p>
                )}

                {flag.status !== "offen" && flag.curator_note && (
                  <div className="mt-2.5 border-l-2 border-stroke pl-3">
                    <p className="text-xs font-medium text-fg-muted">
                      {t("knowledge.flags.curatorNote")}
                    </p>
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
                        className="text-sm text-fg-muted hover:text-danger disabled:opacity-50"
                      >
                        {pendingId === flag.id
                          ? t("knowledge.flags.dismissing")
                          : t("knowledge.flags.dismiss")}
                      </button>
                    )}
                    {flag.status === "verworfen" && (
                      <button
                        type="button"
                        onClick={() => void changeStatus(flag, "offen")}
                        disabled={pendingId === flag.id}
                        className="text-sm text-fg-muted hover:text-fg disabled:opacity-50"
                      >
                        {pendingId === flag.id
                          ? t("knowledge.flags.reopening")
                          : t("knowledge.flags.reopen")}
                      </button>
                    )}
                    {actionError?.id === flag.id && (
                      <span className="text-xs text-danger" role="alert">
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
