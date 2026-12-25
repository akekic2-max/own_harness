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
  const [messages, setMessages] = useState<GroupViewMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Eine laufende Antwort soll immer den aktuellen Stand sehen, nicht den vom Absenden.
  const agentsRef = useRef(agents);
  agentsRef.current = agents;
  const groupIdRef = useRef<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const counter = useRef(0);

  const refresh = useCallback(async () => {
    try {
      setGroups(await api.groups());
    } catch {
      // Keep the sidebar section empty while the groups API is unavailable.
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
  // verworfen.
  const open = useCallback(
    async (id: string) => {
      abort.current?.abort();
      abort.current = null;
      select(id);
      setMessages([]);
      setLimitReached(false);
      setSendError(null);
      setLoading(true);
      try {
        const list = await api.groupMessages(id);
        if (groupIdRef.current === id) {
          setMessages(list.map((message) => toView(message, agentsRef.current)));
        }
      } catch (failure) {
        if (groupIdRef.current === id) setSendError((failure as Error).message);
      } finally {
        if (groupIdRef.current === id) setLoading(false);
      }
    },
    [select],
  );

  const close = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    select(null);
    setMessages([]);
    setLoading(false);
    setStreaming(false);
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
      setGroups((list) => list.filter((group) => group.id !== id));
      if (groupIdRef.current === id) close();
    },
    [close],
  );

  // Schickt eine Nachricht. Mehrere Bots antworten nacheinander, jeder bekommt eine eigene
  // Nachricht. Wechselt man den Chat, landet nichts davon im falschen.
  const send = useCallback(
    async (content: string) => {
      const target = groupIdRef.current;
      if (!target || abort.current) return;
      setSendError(null);
      setLimitReached(false);
      const sameGroup = () => groupIdRef.current === target;
      const userKey = `local-user-${++counter.current}`;
      setMessages((list) => [
        ...list,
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
      const controller = new AbortController();
      abort.current = controller;
      setStreaming(true);
      const patch = (key: string, change: (message: GroupViewMessage) => GroupViewMessage) => {
        if (!sameGroup()) return;
        setMessages((list) =>
          list.map((message) => (message.key === key ? change(message) : message)),
        );
      };

      try {
        await sendGroupMessage(
          target,
          content,
          (event) => {
            if (event.event === "turn") {
              if (!sameGroup()) return;
              const key = `turn-${++counter.current}`;
              cards.set(event.agent_id, key);
              const name =
                agentsRef.current.find((agent) => agent.id === event.agent_id)?.name ?? event.name;
              setMessages((list) => [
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
          controller.signal,
        );
      } catch (failure) {
        if (sameGroup()) {
          if (controller.signal.aborted) {
            setMessages((list) =>
              list.map((message) =>
                message.pending ? { ...message, pending: false, error: t("common.chat.aborted") } : message,
              ),
            );
          } else {
            setSendError((failure as Error).message);
            setMessages((list) =>
              list.map((message) => (message.pending ? { ...message, pending: false } : message)),
            );
          }
        }
      } finally {
        if (abort.current === controller) abort.current = null;
        if (sameGroup()) {
          setStreaming(false);
          if (!controller.signal.aborted) {
            try {
              const list = await api.groupMessages(target);
              if (sameGroup()) {
                setMessages(list.map((message) => toView(message, agentsRef.current)));
              }
            } catch {
              // Keep the streamed messages if the reload fails.
            }
          }
        }
        void refresh();
      }
    },
    [refresh, t],
  );

  const stop = useCallback(() => abort.current?.abort(), []);

  const group = groups.find((entry) => entry.id === groupId) ?? null;

  return {
    groups,
    group,
    groupId,
    messages,
    loading,
    streaming,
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
    stop,
  };
}
