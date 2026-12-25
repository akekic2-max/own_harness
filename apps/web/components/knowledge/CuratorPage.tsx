"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type CuratorPatch, type CuratorRunStatus, type CuratorStatus, type KnowledgeChange } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import {
  SectionBlock,
  StatusText,
  formatDateTime,
  primaryButton,
  type HintState,
} from "./shared";

type DiffKind = "same" | "removed" | "added";

type DiffRow = { kind: DiffKind; text: string };

const DIFF_PREFIX: Record<DiffKind, string> = { same: " ", removed: "−", added: "+" };

const DIFF_CLASS: Record<DiffKind, string> = {
  same: "text-fg-muted",
  removed: "bg-danger/10 text-danger",
  added: "bg-success/10 text-success",
};

const RUN_STATUS_KEY: Record<CuratorRunStatus, MessageKey> = {
  running: "knowledge.curator.run.running",
  ok: "knowledge.curator.run.ok",
  error: "knowledge.curator.run.error",
};

const ACTION_KEY: Record<KnowledgeChange["action"], MessageKey> = {
  created: "knowledge.curator.action.created",
  updated: "knowledge.curator.action.updated",
  deleted: "knowledge.curator.action.deleted",
};

const ACTION_BADGE: Record<KnowledgeChange["action"], string> = {
  created: "bg-success/15 text-success",
  updated: "bg-warning/15 text-warning",
  deleted: "bg-danger/15 text-danger",
};

const POLL_INTERVAL_MS = 5000;
const DIFF_CELL_LIMIT = 1_000_000;

/** Zerlegt Text in Zeilen. Das Zeilenende am Schluss zählt nicht als eigene Zeile. */
function splitLines(value: string | null): string[] {
  if (!value) return [];
  const trimmed = value.endsWith("\n") ? value.slice(0, -1) : value;
  return trimmed === "" ? [] : trimmed.split("\n");
}

/** Zeilenweiser LCS-Diff für den mittleren, unterschiedlichen Teil. */
function lcsDiff(a: string[], b: string[]): DiffRow[] {
  const n = a.length;
  const m = b.length;
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ kind: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ kind: "removed", text: a[i] });
      i += 1;
    } else {
      rows.push({ kind: "added", text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ kind: "removed", text: a[i] });
    i += 1;
  }
  while (j < m) {
    rows.push({ kind: "added", text: b[j] });
    j += 1;
  }
  return rows;
}

/** Einfacher zeilenweiser Diff: gemeinsamer Anfang/Ende bleiben „same“, dazwischen LCS. */
export function diffLines(before: string | null, after: string | null): DiffRow[] {
  const a = splitLines(before);
  const b = splitLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const rows: DiffRow[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > DIFF_CELL_LIMIT) {
    midA.forEach((text) => rows.push({ kind: "removed", text }));
    midB.forEach((text) => rows.push({ kind: "added", text }));
  } else {
    rows.push(...lcsDiff(midA, midB));
  }
  for (let index = endA; index < a.length; index += 1) {
    rows.push({ kind: "same", text: a[index] });
  }
  return rows;
}

/**
 * Eine Änderung des Curators. Der Vergleich wird erst beim Aufklappen berechnet, weil er bei
 * langen Texten dauert.
 */
function ChangeRow({
  change,
  reverting,
  error,
  onRevert,
}: {
  change: KnowledgeChange;
  reverting: boolean;
  error: string | null;
  onRevert: (change: KnowledgeChange) => void;
}) {
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const reverted = change.reverted_at !== null;
  const lines = useMemo(
    () => (open ? diffLines(change.before, change.after) : []),
    [open, change.before, change.after],
  );
  const meta = [
    change.reason,
    change.source ? t("knowledge.shared.source", { source: change.source }) : null,
    formatDateTime(change.created_at, locale),
  ].filter(Boolean);

  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-2xs font-semibold tracking-wide uppercase ${ACTION_BADGE[change.action]}`}
        >
          {t(ACTION_KEY[change.action])}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-sm" title={change.path}>
          {change.path}
        </span>
        {reverted && (
          <span className="shrink-0 text-xs text-fg-muted">
            {t("knowledge.curator.reverted")}
          </span>
        )}
      </div>

      <p className="mt-1 text-xs break-words text-fg-muted">{meta.join(" · ")}</p>

      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="text-fg-muted hover:text-fg"
        >
          {open ? t("knowledge.curator.hideDiff") : t("knowledge.curator.showDiff")}
        </button>
        {!reverted && (
          <button
            type="button"
            onClick={() => onRevert(change)}
            disabled={reverting}
            className="text-fg-muted hover:text-fg disabled:opacity-50"
          >
            {reverting ? t("knowledge.curator.reverting") : t("knowledge.curator.revert")}
          </button>
        )}
      </div>

      {error && (
        <p className="mt-1.5 text-xs text-danger" role="alert">
          {error}
        </p>
      )}

      {open && (
        <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-stroke bg-pane py-2 font-mono text-xs leading-relaxed">
          {lines.length === 0 ? (
            <p className="px-3 text-fg-muted">{t("knowledge.curator.noLines")}</p>
          ) : (
            lines.map((line, index) => (
              <div
                key={index}
                className={`px-3 break-words whitespace-pre-wrap ${DIFF_CLASS[line.kind]}`}
              >
                <span className="select-none">{DIFF_PREFIX[line.kind]} </span>
                {line.text}
              </div>
            ))
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Der Curator pflegt nachts das gemeinsame Wissen. Hier stellt man ihn ein, startet ihn und prüft
 * seine Änderungen.
 */
export function CuratorPage({
  onOpenFlags,
  onKnowledgeChanged,
}: {
  onOpenFlags: (count: number) => void;
  onKnowledgeChanged: () => void;
}) {
  const { t, locale, language } = useT();
  const [curator, setCurator] = useState<CuratorStatus | null>(null);
  const [curatorError, setCuratorError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [polling, setPolling] = useState(false);

  const [timeDraft, setTimeDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [settingsHint, setSettingsHint] = useState<HintState>(null);
  const saveCounter = useRef(0);

  const [starting, setStarting] = useState(false);
  const [runHint, setRunHint] = useState<HintState>(null);

  const [changes, setChanges] = useState<KnowledgeChange[] | null>(null);
  const [changesError, setChangesError] = useState<string | null>(null);
  const [changesAttempt, setChangesAttempt] = useState(0);
  const [revertingId, setRevertingId] = useState<number | null>(null);
  const [revertError, setRevertError] = useState<{ id: number; text: string } | null>(null);

  const loadChanges = useCallback(async () => {
    try {
      const data = await api.knowledgeChanges(100);
      setChanges(data);
      setChangesError(null);
    } catch (failure: unknown) {
      setChangesError((failure as Error).message);
    }
  }, [language]);

  useEffect(() => {
    let active = true;
    setCuratorError(null);
    api
      .curator()
      .then((data) => {
        if (!active) return;
        setCurator(data);
        onOpenFlags(data.open_flags);
        if (data.running) setPolling(true);
      })
      .catch((failure: unknown) => {
        if (active) setCuratorError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [attempt, onOpenFlags, language]);

  useEffect(() => {
    void loadChanges();
  }, [loadChanges, changesAttempt]);

  // Solange er läuft, wird regelmäßig nachgesehen. Danach werden Änderungen und Fachwissen neu
  // geladen.
  useEffect(() => {
    if (!polling) return;
    let active = true;
    const timer = window.setInterval(() => {
      api
        .curator()
        .then((data) => {
          if (!active) return;
          setCurator(data);
          onOpenFlags(data.open_flags);
          if (!data.running) {
            setPolling(false);
            void loadChanges();
            onKnowledgeChanged();
          }
        })
        .catch(() => {
          // Nächster Versuch beim nächsten Intervall.
        });
    }, POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [polling, onOpenFlags, onKnowledgeChanged, loadChanges]);

  // Bei schnellen Klicks hintereinander zählt nur die letzte Antwort, sonst spränge die Anzeige
  // zurück.
  async function saveSettings(patch: CuratorPatch) {
    saveCounter.current += 1;
    const ticket = saveCounter.current;
    setSaving(true);
    setSettingsHint(null);
    try {
      const next = await api.updateCurator(patch);
      if (ticket !== saveCounter.current) return;
      setCurator(next);
      onOpenFlags(next.open_flags);
      setTimeDraft(null);
      setSettingsHint({ text: t("knowledge.shared.saved"), error: false });
    } catch (failure: unknown) {
      if (ticket !== saveCounter.current) return;
      setTimeDraft(null);
      setSettingsHint({ text: (failure as Error).message, error: true });
    } finally {
      if (ticket === saveCounter.current) setSaving(false);
    }
  }

  async function runNow() {
    setStarting(true);
    setRunHint(null);
    try {
      await api.runCurator();
      setCurator((current) => (current ? { ...current, running: true } : current));
      setPolling(true);
    } catch (failure: unknown) {
      setRunHint({ text: (failure as Error).message, error: true });
    } finally {
      setStarting(false);
    }
  }

  async function revertChange(change: KnowledgeChange) {
    if (!window.confirm(t("knowledge.curator.revertConfirm", { path: change.path }))) return;
    setRevertingId(change.id);
    setRevertError(null);
    try {
      const updated = await api.revertChange(change.id);
      setChanges((current) =>
        current
          ? current.map((entry) => (entry.id === updated.id ? updated : entry))
          : current,
      );
      onKnowledgeChanged();
      void loadChanges();
    } catch (failure: unknown) {
      setRevertError({ id: change.id, text: (failure as Error).message });
    } finally {
      setRevertingId(null);
    }
  }

  const lastRun = curator?.last_run ?? null;
  const timeValue = timeDraft ?? curator?.time ?? "";

  return (
    <div className="space-y-5">
      <SectionBlock label={t("knowledge.curator.status")}>
        {curatorError && !curator ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-danger" role="alert">
              {t("knowledge.curator.statusError", { error: curatorError })}
            </p>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="text-sm text-fg-muted hover:text-fg"
            >
              {t("knowledge.shared.retry")}
            </button>
          </div>
        ) : !curator ? (
          <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
        ) : (
          <div className="space-y-1 text-sm">
            {curator.running && (
              <p className="flex items-center gap-2 text-fg-muted" aria-live="polite">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
                {t("knowledge.curator.running")}
              </p>
            )}
            {lastRun ? (
              <>
                <p>
                  {t("knowledge.curator.lastRun", {
                    date: formatDateTime(lastRun.started_at, locale),
                  })}
                  <span
                    className={
                      lastRun.status === "error"
                        ? " text-danger"
                        : " text-fg-muted"
                    }
                  >
                    {" "}
                    · {t(RUN_STATUS_KEY[lastRun.status])}
                  </span>
                </p>
                {lastRun.summary && (
                  <p className="break-words whitespace-pre-wrap text-fg-muted">
                    {lastRun.summary}
                  </p>
                )}
                {lastRun.status === "error" && lastRun.error && (
                  <p className="break-words whitespace-pre-wrap text-danger">
                    {lastRun.error}
                  </p>
                )}
              </>
            ) : (
              !curator.running && (
                <p className="text-fg-muted">{t("knowledge.curator.noRun")}</p>
              )
            )}
            {curatorError && (
              <p className="text-xs text-danger" role="alert">
                {curatorError}
              </p>
            )}
          </div>
        )}
      </SectionBlock>

      <SectionBlock label={t("knowledge.curator.settings")}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="curator-time" className="text-sm">
              {t("knowledge.curator.dailyAt")}
            </label>
            <input
              id="curator-time"
              type="time"
              value={timeValue}
              onChange={(event) => {
                const value = event.target.value;
                setTimeDraft(value);
                if (value !== "") void saveSettings({ time: value });
              }}
              disabled={!curator}
              className="rounded-lg border border-stroke bg-field px-2.5 py-1.5 text-sm focus-field disabled:opacity-50"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">
              {curator
                ? curator.enabled
                  ? t("knowledge.curator.active")
                  : t("knowledge.curator.inactive")
                : ""}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={curator?.enabled ?? false}
              aria-label={
                curator?.enabled
                  ? t("knowledge.curator.disable")
                  : t("knowledge.curator.enable")
              }
              onClick={() => void saveSettings({ enabled: !curator?.enabled })}
              disabled={!curator || saving}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                curator?.enabled ? "bg-accent" : "bg-stroke-strong"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
                  curator?.enabled ? "translate-x-4 bg-accent-fg" : "bg-pane ring-1 ring-stroke"
                }`}
              />
            </button>
          </div>

          <StatusText hint={settingsHint} />

          <div className="flex flex-wrap items-center gap-3 border-t border-stroke pt-3">
            <button
              type="button"
              onClick={() => void runNow()}
              disabled={!curator || starting || curator.running}
              className={primaryButton}
            >
              {starting ? t("knowledge.curator.starting") : t("knowledge.curator.runNow")}
            </button>
            <StatusText hint={runHint} />
          </div>
        </div>
      </SectionBlock>

      <SectionBlock label={t("knowledge.curator.changes")}>
        <div>
          {changesError && (
            <p
              className="mb-2 flex flex-wrap items-center gap-2 text-xs text-danger"
              role="alert"
            >
              {t("knowledge.curator.changesError", { error: changesError })}
              <button
                type="button"
                onClick={() => setChangesAttempt((value) => value + 1)}
                className="text-fg-muted underline hover:text-fg"
              >
                {t("knowledge.shared.retry")}
              </button>
            </p>
          )}
          {changes === null ? (
            !changesError && (
              <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>
            )
          ) : changes.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("knowledge.curator.noChanges")}</p>
          ) : (
            <ul className="divide-y divide-stroke">
              {changes.map((change) => (
                <ChangeRow
                  key={change.id}
                  change={change}
                  reverting={revertingId === change.id}
                  error={revertError?.id === change.id ? revertError.text : null}
                  onRevert={(entry) => void revertChange(entry)}
                />
              ))}
            </ul>
          )}
        </div>
      </SectionBlock>
    </div>
  );
}
