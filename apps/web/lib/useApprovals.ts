"use client";

import { useCallback, useEffect, useState } from "react";
import { decidedApproval } from "./approvals";
import { api, streamMessage, type ApprovalDecision, type PendingApproval } from "./api";

const POLL_MS = 30_000;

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

  // Die Antwort des Bots läuft hier und nicht im Fenster: Bricht die Verbindung ab, bricht auch der
  // Bot ab. So darf man das Fenster gleich nach dem Klick schließen.
  async function decide(item: PendingApproval, answer: ApprovalDecision) {
    const setRun = (run: ApprovalRun) => setRuns((all) => ({ ...all, [item.chat_id]: run }));
    setDecided((list) => [...list, decidedApproval(item, answer)]);
    setRun({ state: "running" });
    let result: ApprovalRun = { state: "done" };
    try {
      await streamMessage(
        item.chat_id,
        { approvalId: item.id, answer },
        { onText: () => {}, onActivity: () => {} },
        new AbortController().signal,
      );
    } catch (failure) {
      result = { state: "failed", error: (failure as Error).message };
    }
    // Kam die Entscheidung nicht an, ist die Karte beim Server noch offen und erscheint wieder.
    const open = await load();
    if (open) setDecided((list) => list.filter((entry) => !open.some((o) => o.id === entry.id)));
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
