"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  streamMessage,
  type Agent,
  type Chat,
  type Consult,
  type MediaItem,
  type Message,
  type ModelChoice,
  type NewAgentPayload,
  type TurnInput,
  type Upload,
} from "./api";
import { useT, type MessageKey } from "./i18n";

const LAST_AGENT = "lastAgent";

/** All state of the main screen: agents, the selected agent's chats and the open chat. */
export function useWorkspace() {
  const { t, language } = useT();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activity, setActivity] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [uploadTick, setUploadTick] = useState(0);
  const [loadError, setLoadError] = useState<MessageKey | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    api
      .agents()
      .then((list) => {
        setAgents(list);
        const saved = localStorage.getItem(LAST_AGENT);
        setAgentId((current) =>
          list.some((a) => a.id === current)
            ? current
            : (list.find((a) => a.id === saved)?.id ?? list[0]?.id ?? null),
        );
      })
      .catch(() => setLoadError("common.error.serverConnection"));
  }, [language]);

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

  const ensureChat = useCallback(async () => {
    if (chatId) return chatId;
    if (!agentId) throw new Error(t("common.error.noAgent"));
    const id = (await api.createChat(agentId)).id;
    setChatId(id);
    return id;
  }, [agentId, chatId, t]);

  const send = useCallback(
    async (text: string, files: Upload[] = []) => {
      if (!agentId || streaming) return;
      const id = await ensureChat();
      const shown = files.length
        ? `${text}\n\n${t("common.chat.attachments", { files: files.map((f) => f.name).join(", ") })}`
        : text;
      setMessages((list) => [
        ...list,
        { role: "user", content: shown, error: null },
        { role: "assistant", content: "", error: null },
      ]);
      await runTurn(id, { content: text, files: files.map((f) => f.path) });
      await refreshChats(agentId);
    },
    [agentId, streaming, ensureChat, refreshChats, t],
  );

  const regenerate = useCallback(async () => {
    if (!chatId || streaming) return;
    setMessages((list) => withLast(list, () => ({ role: "assistant", content: "", error: null })));
    await runTurn(chatId, { regenerate: true });
  }, [chatId, streaming, t]);

  const attach = useCallback(
    async (file: File) => {
      const saved = await api.upload(await ensureChat(), file);
      setUploadTick((n) => n + 1);
      return saved;
    },
    [ensureChat],
  );

  const setModel = useCallback(async (choice: ModelChoice) => {
    if (!agentId) return;
    const saved = await api.setModel(agentId, choice);
    setAgents((list) => list.map((a) => (a.id === agentId ? { ...a, model: saved } : a)));
  }, [agentId]);

  const setAgentModel = useCallback(async (id: string, choice: ModelChoice) => {
    const saved = await api.setModel(id, choice);
    setAgents((list) => list.map((a) => (a.id === id ? { ...a, model: saved } : a)));
  }, []);

  const updateAgent = useCallback(async (id: string, patch: { name: string }) => {
    const saved = await api.updateAgent(id, patch);
    setAgents((list) => list.map((a) => (a.id === id ? saved : a)));
    return saved;
  }, []);

  const setAgentAvatar = useCallback(async (id: string, file: File) => {
    const saved = await api.uploadAvatar(id, file);
    setAgents((list) => list.map((a) => (a.id === id ? saved : a)));
    return saved;
  }, []);

  const removeAgentAvatar = useCallback(async (id: string) => {
    await api.deleteAvatar(id);
    setAgents((list) => list.map((a) => (a.id === id ? { ...a, avatar_url: null } : a)));
  }, []);

  const addAgent = useCallback(async (payload: NewAgentPayload) => {
    const created = await api.createAgent(payload);
    const list = await api.agents();
    setAgents(list);
    setAgentId(created.id);
    return created;
  }, []);

  const deleteAgent = useCallback(
    async (id: string) => {
      await api.deleteAgent(id);
      const list = await api.agents();
      setAgents(list);
      if (id === agentId) setAgentId(list[0]?.id ?? null);
    },
    [agentId],
  );

  const renameChat = useCallback(
    async (id: string, title: string) => {
      await api.renameChat(id, title);
      if (agentId) await refreshChats(agentId);
    },
    [agentId, refreshChats],
  );

  const deleteAllChats = useCallback(
    async (id: string) => {
      await api.deleteAllChats(id);
      if (id === agentId) {
        newChat();
        await refreshChats(id);
      }
    },
    [agentId, newChat, refreshChats],
  );

  async function runTurn(id: string, input: TurnInput) {
    const controller = new AbortController();
    abort.current = controller;
    setStreaming(true);
    setActivity(null);
    try {
      await streamMessage(id, input, handlers(), controller.signal);
    } catch (error) {
      const aborted = controller.signal.aborted;
      updateLast({ error: aborted ? t("common.chat.aborted") : (error as Error).message });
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
      onConsult: (consult: Consult) => {
        setMessages((list) =>
          withLast(list, (m) => {
            const existing = m.consults ?? [];
            const found = existing.some((item) => item.id === consult.id);
            return {
              ...m,
              consults: found
                ? existing.map((item) => (item.id === consult.id ? consult : item))
                : [...existing, consult],
            };
          }),
        );
      },
      onMedia: (item: MediaItem) => {
        setMessages((list) =>
          withLast(list, (m) => ({ ...m, media: [...(m.media ?? []), item] })),
        );
      },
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
    uploadTick,
    loadError,
    selectAgent: setAgentId,
    openChat,
    newChat,
    deleteChat,
    deleteAllChats,
    renameChat,
    send,
    regenerate,
    attach,
    setModel,
    setAgentModel,
    updateAgent,
    setAgentAvatar,
    removeAgentAvatar,
    addAgent,
    deleteAgent,
    stop: () => abort.current?.abort(),
  };
}

function withLast(list: Message[], change: (m: Message) => Message): Message[] {
  if (list.length === 0) return list;
  return [...list.slice(0, -1), change(list[list.length - 1])];
}
