"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  sendGroupMessage,
  type Agent,
  type Group,
  type GroupMessage,
  type MediaItem,
} from "./api";
import { useT } from "./i18n";
import { useRuns } from "./useRuns";

/** Eine Nachricht auf dem Bildschirm. „pending“ heißt: Der Bot schreibt noch daran. */
export type GroupViewMessage = {
  key: string;
  role: "user" | "assistant";
  agent_id: string | null;
  agentName: string | null;
  content: string;
  error: string | null;
  media: MediaItem[] | null;
  pending: boolean;
};

/** Macht aus einer gespeicherten Nachricht eine für den Bildschirm, mit dem Namen des Bots. */
function toView(message: GroupMessage, agents: Agent[]): GroupViewMessage {
  return {
    key: `m-${message.id}`,
    role: message.role,
    agent_id: message.agent_id,
    agentName: message.agent_id
      ? (agents.find((agent) => agent.id === message.agent_id)?.name ?? null)
      : null,
    content: message.content,
    error: message.error,
    media: message.media,
    pending: false,
  };
}

/** Group chats: list, open group, messages and streaming of several bot turns. */
export function useGroups(agents: Agent[]) {
  const { t, language } = useT();
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<GroupViewMessage[]>([]);
  const answers = useRuns<GroupViewMessage>();
  // Wahr, sobald die Liste einmal abgefragt ist, auch wenn das nicht geklappt hat.
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Eine laufende Antwort soll immer den aktuellen Stand sehen, nicht den vom Absenden.
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const groupIdRef = useRef<string | null>(null);
  const counter = useRef(0);
  // Antworten hier gerade Bots, zählt ihr Verlauf. Der geladene kennt die neuen Antworten noch nicht.
  const run = groupId ? answers.runs[groupId] : undefined;
  const messages = run?.messages ?? loaded;

  const refresh = useCallback(async () => {
    try {
      setGroups(await api.groups());
    } catch {
      // Keep the sidebar section empty while the groups API is unavailable.
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, language]);

  const select = useCallback((id: string | null) => {
    groupIdRef.current = id;
    setGroupId(id);
  }, []);

  // Öffnet einen Gruppenchat. Kommt die Antwort erst nach einem weiteren Wechsel, wird sie
  // verworfen. Bots, die im vorigen Chat noch antworten, machen dort weiter.
  const open = useCallback(
    async (id: string) => {
      select(id);
      setLoaded([]);
      setLimitReached(false);
      setSendError(null);
      if (answers.isRunning(id)) return setLoading(false);
      setLoading(true);
      try {
        const list = await api.groupMessages(id);
        if (groupIdRef.current === id) {
          setLoaded(list.map((message) => toView(message, agentsRef.current)));
        }
      } catch (failure) {
        if (groupIdRef.current === id) setSendError((failure as Error).message);
      } finally {
        if (groupIdRef.current === id) setLoading(false);
      }
    },
    [answers.isRunning, select],
  );

  const close = useCallback(() => {
    select(null);
    setLoaded([]);
    setLoading(false);
    setLimitReached(false);
    setSendError(null);
  }, [select]);

  const create = useCallback(
    async (title: string, agentIds: string[]) => {
      const created = await api.createGroup(title, agentIds);
      await refresh();
      setGroups((list) =>
        list.some((group) => group.id === created.id) ? list : [...list, created],
      );
      await open(created.id);
      return created;
    },
    [open, refresh],
  );

  const rename = useCallback(async (id: string, title: string) => {
    const saved = await api.updateGroup(id, { title });
    setGroups((list) => list.map((group) => (group.id === id ? saved : group)));
  }, []);

  const updateMembers = useCallback(async (id: string, agentIds: string[]) => {
    const saved = await api.updateGroup(id, { agent_ids: agentIds });
    setGroups((list) => list.map((group) => (group.id === id ? saved : group)));
    return saved;
  }, []);

  const remove = useCallback(
    async (id: string) => {
      await api.deleteGroup(id);
      answers.stop(id);
      setGroups((list) => list.filter((group) => group.id !== id));
      if (groupIdRef.current === id) close();
    },
    [answers.stop, close],
  );

  // Schickt eine Nachricht. Mehrere Bots antworten nacheinander, jeder bekommt eine eigene
  // Nachricht. Wechselt man den Chat, landet nichts davon im falschen.
  const send = useCallback(
    async (content: string) => {
      const target = groupIdRef.current;
      if (!target || answers.isRunning(target)) return;
      setSendError(null);
      setLimitReached(false);
      const sameGroup = () => groupIdRef.current === target;
      const userKey = `local-user-${++counter.current}`;
      const signal = answers.start(target, [
        ...messages,
        {
          key: userKey,
          role: "user",
          agent_id: null,
          agentName: null,
          content,
          error: null,
          media: null,
          pending: false,
        },
      ]);

      // Welcher Bot gerade in welche Nachricht schreibt.
      const cards = new Map<string, string>();
      const update = (change: (list: GroupViewMessage[]) => GroupViewMessage[]) =>
        answers.change(target, (running) => ({ messages: change(running.messages) }));
      const patch = (key: string, change: (message: GroupViewMessage) => GroupViewMessage) =>
        update((list) => list.map((message) => (message.key === key ? change(message) : message)));

      try {
        await sendGroupMessage(
          target,
          content,
          (event) => {
            if (event.event === "turn") {
              const key = `turn-${++counter.current}`;
              cards.set(event.agent_id, key);
              const name =
                agentsRef.current.find((agent) => agent.id === event.agent_id)?.name ?? event.name;
              update((list) => [
                ...list,
                {
                  key,
                  role: "assistant",
                  agent_id: event.agent_id,
                  agentName: name,
                  content: "",
                  error: null,
                  media: null,
                  pending: true,
                },
              ]);
            }
            if (event.event === "delta") {
              const key = cards.get(event.agent_id);
              if (key) patch(key, (message) => ({ ...message, content: message.content + event.text }));
            }
            if (event.event === "media") {
              const key = cards.get(event.agent_id);
              if (key) {
                patch(key, (message) => ({
                  ...message,
                  media: [
                    ...(message.media ?? []),
                    { path: event.path, kind: event.kind, name: event.name },
                  ],
                }));
              }
            }
            if (event.event === "turn_done") {
              const key = cards.get(event.agent_id);
              if (key) patch(key, (message) => ({ ...message, pending: false, error: event.error }));
            }
            if (event.event === "done") {
              if (event.limit_reached && sameGroup()) setLimitReached(true);
            }
          },
          signal,
        );
      } catch (failure) {
        const error = signal.aborted ? t("common.chat.aborted") : null;
        update((list) =>
          list.map((message) => (message.pending ? { ...message, pending: false, error } : message)),
        );
        if (!signal.aborted && sameGroup()) setSendError((failure as Error).message);
      } finally {
        const list = answers.finish(target);
        if (sameGroup()) {
          setLoaded(list);
          if (!signal.aborted) {
            try {
              const stored = await api.groupMessages(target);
              if (sameGroup() && !answers.isRunning(target)) {
                setLoaded(stored.map((message) => toView(message, agentsRef.current)));
              }
            } catch {
              // Keep the streamed messages if the reload fails.
            }
          }
        }
        void refresh();
      }
    },
    [answers, messages, refresh, t],
  );

  const group = groups.find((entry) => entry.id === groupId) ?? null;

  return {
    groups,
    ready,
    group,
    groupId,
    messages,
    loading,
    streaming: run !== undefined,
    running: Object.keys(answers.runs).length,
    limitReached,
    sendError,
    refresh,
    open,
    close,
    create,
    rename,
    remove,
    updateMembers,
    send,
    stop: () => groupId && answers.stop(groupId),
  };
}
