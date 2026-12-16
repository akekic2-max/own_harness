"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, streamMessage, type Agent, type Chat, type Message } from "./api";

const LAST_AGENT = "lastAgent";

/** All state of the main screen: agents, the selected agent's chats and the open chat. */
export function useWorkspace() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activity, setActivity] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    api
      .agents()
      .then((list) => {
        setAgents(list);
        const saved = localStorage.getItem(LAST_AGENT);
        setAgentId(list.find((a) => a.id === saved)?.id ?? list[0]?.id ?? null);
      })
      .catch(() => setLoadError("Die Verbindung zum Server ist fehlgeschlagen."));
  }, []);

  const refreshChats = useCallback(async (id: string) => setChats(await api.chats(id)), []);

  useEffect(() => {
    if (!agentId) return;
    localStorage.setItem(LAST_AGENT, agentId);
    setChatId(null);
    setMessages([]);
    refreshChats(agentId).catch(() => setChats([]));
  }, [agentId, refreshChats]);

  const openChat = useCallback(async (id: string) => {
    setChatId(id);
    setMessages(await api.messages(id));
  }, []);

  const newChat = useCallback(() => {
    abort.current?.abort();
    setChatId(null);
    setMessages([]);
  }, []);

  const deleteChat = useCallback(
    async (id: string) => {
      await api.deleteChat(id);
      if (id === chatId) newChat();
      if (agentId) await refreshChats(agentId);
    },
    [agentId, chatId, newChat, refreshChats],
  );

  const send = useCallback(
    async (text: string) => {
      if (!agentId || streaming) return;
      const id = chatId ?? (await api.createChat(agentId)).id;
      setChatId(id);
      setMessages((list) => [
        ...list,
        { role: "user", content: text, error: null },
        { role: "assistant", content: "", error: null },
      ]);
      await runTurn(id, text);
      await refreshChats(agentId);
    },
    [agentId, chatId, streaming, refreshChats],
  );

  async function runTurn(id: string, text: string) {
    const controller = new AbortController();
    abort.current = controller;
    setStreaming(true);
    setActivity(null);
    try {
      await streamMessage(id, text, handlers(), controller.signal);
    } catch (error) {
      const aborted = controller.signal.aborted;
      updateLast({ error: aborted ? "Abgebrochen" : (error as Error).message });
    } finally {
      setStreaming(false);
      setActivity(null);
    }
  }

  function handlers() {
    return {
      onText: (chunk: string) => {
        setActivity(null);
        setMessages((list) => withLast(list, (m) => ({ ...m, content: m.content + chunk })));
      },
      onActivity: setActivity,
    };
  }

  function updateLast(patch: Partial<Message>) {
    setMessages((list) => withLast(list, (m) => ({ ...m, ...patch })));
  }

  return {
    agents,
    agent: agents.find((a) => a.id === agentId) ?? null,
    agentId,
    chats,
    chatId,
    messages,
    activity,
    streaming,
    loadError,
    selectAgent: setAgentId,
    openChat,
    newChat,
    deleteChat,
    send,
    stop: () => abort.current?.abort(),
  };
}

function withLast(list: Message[], change: (m: Message) => Message): Message[] {
  if (list.length === 0) return list;
  return [...list.slice(0, -1), change(list[list.length - 1])];
}
