"use client";

import { useCallback, useEffect, useState } from "react";
import { decidedApproval } from "./approvals";
import { isUnreachable } from "./connection";
import { translate } from "./i18n";
import { loadPreferences } from "./preferences";
import { api, ConnectionLost, followAnswer, streamMessage, type ApprovalDecision, type PendingApproval } from "./api";

const POLL_MS = 30_000;
const RETRY_MS = 3_000;

// Hier zählt nur, wann der Bot fertig ist. Was er schreibt, zeigt der Chat.
const SILENT = { onText: () => {}, onActivity: () => {} };

/** What a bot does after a decision in the approvals window. */
export type ApprovalRun = { state: "running" | "done" } | { state: "failed"; error: string };

/**
 * Open approvals of all bots and the decisions made outside the chat.
 *
 * `refreshKey` reloads the list at once when it changes, e.g. after a chat turn.
 * `onSettled` gets the chat whose bot has finished continuing.
 */
export function useApprovals(refreshKey: string, onSettled: (chatId: string) => void) {
  const [pending, setPending] = useState<PendingApproval[]>([]);
  const [decided, setDecided] = useState<PendingApproval[]>([]);
  const [runs, setRuns] = useState<Record<string, ApprovalRun>>({});
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.pendingApprovals();
      setPending(list);
      setLoadFailed(false);
      return list;
    } catch {
      // Die letzte bekannte Liste bleibt stehen, das Fenster weist darauf hin.
      setLoadFailed(true);
      return null;
    }
  }, []);

  // Tägliche Läufe halten im Hintergrund an, deshalb wird regelmäßig nachgesehen.
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load, refreshKey]);

  // Die Antwort des Bots läuft hier und nicht im Fenster. So darf man es gleich nach dem Klick schließen.
  async function decide(item: PendingApproval, answer: ApprovalDecision) {
    const setRun = (run: ApprovalRun) => setRuns((all) => ({ ...all, [item.chat_id]: run }));
    setDecided((list) => [...list, decidedApproval(item, answer)]);
    setRun({ state: "running" });
    let result: ApprovalRun = { state: "done" };
    try {
      await streamMessage(
        item.chat_id,
        { approvalId: item.id, answer },
        SILENT,
        new AbortController().signal,
      );
    } catch (failure) {
      result =
        isCutOff(failure)
          ? await waitForEnd(item.chat_id)
          : { state: "failed", error: (failure as Error).message };
    }
    // Kam die Entscheidung nicht an, ist die Karte beim Server noch offen und erscheint wieder.
    const open = await load();
    if (open) setDecided((list) => list.filter((entry) => !open.some((o) => o.id === entry.id)));
    if (result.state === "done" && open?.some((entry) => entry.id === item.id)) {
      result = { state: "failed", error: translate(loadPreferences().language, "common.chat.aborted") };
    }
    if (result.state === "failed") await showStoredStatus(item);
    setRun(result);
    onSettled(item.chat_id);
  }

  // Nach einem Fehler zählt, was der Server gespeichert hat: Vielleicht wurde schon im Chat oder auf
  // einem anderen Gerät anders entschieden.
  async function showStoredStatus(item: PendingApproval) {
    const messages = await api.messages(item.chat_id).catch(() => []);
    const stored = messages.flatMap((m) => m.approvals ?? []).find((a) => a.id === item.id);
    if (!stored) return;
    setDecided((list) =>
      list.map((entry) => (entry.id === item.id ? { ...entry, ...stored } : entry)),
    );
  }

  /** Forget finished decisions, so the window shows only open requests next time. */
  function clearFinished() {
    const running = (chatId: string) => runs[chatId]?.state === "running";
    setDecided((list) => list.filter((item) => running(item.chat_id)));
    setRuns((all) => Object.fromEntries(Object.entries(all).filter(([chatId]) => running(chatId))));
  }

  const open = pending.filter((item) => !decided.some((entry) => entry.id === item.id));
  return { open, decided, runs, loadFailed, load, decide, clearFinished };
}

// Dann ist offen, ob die Entscheidung ankam und der Bot schon weiterarbeitet.
const isCutOff = (failure: unknown) => failure instanceof ConnectionLost || isUnreachable(failure);

// Das Handy trennt die Verbindung, wenn der Bildschirm ausgeht. Der Bot arbeitet dann weiter, und hier folgt man
// ihm wieder, sobald er zu erreichen ist.
async function waitForEnd(chatId: string): Promise<ApprovalRun> {
  for (;;) {
    try {
      await followAnswer(chatId, SILENT, new AbortController().signal, async () => {});
      return { state: "done" };
    } catch (failure) {
      if (!isCutOff(failure)) return { state: "failed", error: (failure as Error).message };
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}
