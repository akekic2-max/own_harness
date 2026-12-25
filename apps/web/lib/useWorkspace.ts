"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  streamMessage,
  type Agent,
  type Approval,
  type ApprovalDecision,
  type Chat,
  type Consult,
  type MediaItem,
  type Message,
  type ModelChoice,
  type NewAgentPayload,
  type TurnInput,
  type Upload,
} from "./api";
import { decidedApproval } from "./approvals";
import { useT, type MessageKey } from "./i18n";

/** The bot that opens on the next start. */
export const LAST_AGENT = "lastAgent";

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
  // Chat to open once its agent is selected; selecting an agent otherwise starts empty.
  const nextChat = useRef<string | null>(null);
  // Eine Antwort läuft weiter, wenn jemand den Chat oder Bot wechselt. Text und Freigabe-Karten
  // dürfen dann nicht im falschen Chat landen.
  const selectedAgent = useRef(agentId);
  selectedAgent.current = agentId;
  const shownChat = useRef<string | null>(null);
  // Der Chat, dessen laufende Antwort gerade auf dem Bildschirm wächst.
  const liveChat = useRef<string | null>(null);

  // Beim Start den zuletzt benutzten Bot öffnen, sonst den ersten.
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

  // Eine späte Antwort zählt nur, wenn der Bot noch ausgewählt ist.
  const refreshChats = useCallback(async (id: string) => {
    const list = await api.chats(id);
    if (selectedAgent.current === id) setChats(list);
  }, []);

  // Merkt sich, welcher Chat zu sehen ist, auch für Antworten, die später eintreffen.
  const showChat = useCallback((id: string | null) => {
    shownChat.current = id;
    liveChat.current = null;
    setChatId(id);
  }, []);

  const openChat = useCallback(
    async (id: string) => {
      showChat(id);
      const list = await api.messages(id);
      if (shownChat.current === id) setMessages(list);
    },
    [showChat],
  );

  // Holt den Chat neu, wenn außerhalb etwas passiert ist, etwa eine Entscheidung unter „Freigaben“.
  const reloadChat = useCallback(
    (id: string) => {
      if (shownChat.current === id && liveChat.current !== id) void openChat(id);
    },
    [openChat],
  );

  // Beim Wechsel des Bots beginnt ein leerer Chat, außer es soll ein bestimmter geöffnet werden.
  useEffect(() => {
    if (!agentId) return;
    localStorage.setItem(LAST_AGENT, agentId);
    showChat(null);
    setMessages([]);
    refreshChats(agentId).catch(() => setChats([]));
    const next = nextChat.current;
    nextChat.current = null;
    if (next) void openChat(next);
  }, [agentId, refreshChats, openChat, showChat]);

  // Öffnet einen bestimmten Chat, auch bei einem anderen Bot, z. B. aus „Freigaben“.
  const openAgentChat = useCallback(
    (agent: string, id: string) => {
      if (agent === agentId) {
        void openChat(id);
        return;
      }
      nextChat.current = id;
      setAgentId(agent);
    },
    [agentId, openChat],
  );

  const newChat = useCallback(() => {
    abort.current?.abort();
    showChat(null);
    setMessages([]);
  }, [showChat]);

  const deleteChat = useCallback(
    async (id: string) => {
      await api.deleteChat(id);
      if (id === chatId) newChat();
      if (agentId) await refreshChats(agentId);
    },
    [agentId, chatId, newChat, refreshChats],
  );

  // Ein neuer Chat entsteht erst mit der ersten Nachricht oder Datei. So bleiben keine leeren
  // zurück.
  const ensureChat = useCallback(async () => {
    if (chatId) return chatId;
    if (!agentId) throw new Error(t("common.error.noAgent"));
    const id = (await api.createChat(agentId)).id;
    showChat(id);
    return id;
  }, [agentId, chatId, showChat, t]);

  // Zeigt die Nachricht sofort an und füllt die leere Antwort darunter, während der Bot schreibt.
  const send = useCallback(
    async (text: string, files: Upload[] = []) => {
      if (!agentId || streaming) return;
      const id = await ensureChat();
      const shown = files.length
        ? `${text}\n\n${t("common.chat.attachments", { files: files.map((f) => f.name).join(", ") })}`
        : text;
      setMessages((list) => [
        ...list.map(expireApprovals),
        { role: "user", content: shown, error: null },
        { role: "assistant", content: "", error: null },
      ]);
      await runTurn(id, { content: text, files: files.map((f) => f.path) });
      await refreshChats(agentId);
    },
    [agentId, streaming, ensureChat, refreshChats, t],
  );

  // Leert die letzte Antwort und lässt sie neu schreiben.
  const regenerate = useCallback(async () => {
    if (!chatId || streaming) return;
    setMessages((list) => withLast(list, () => ({ role: "assistant", content: "", error: null })));
    await runTurn(chatId, { regenerate: true });
  }, [chatId, streaming, t]);

  // Entscheidet über eine Freigabe. Erst nach der letzten offenen Karte kommt eine neue Antwort
  // dazu.
  const decide = useCallback(
    async (approvalId: string, answer: ApprovalDecision) => {
      if (!chatId || !agentId || streaming) return;
      const batch = messages.find((m) => m.approvals?.some((a) => a.id === approvalId))?.approvals;
      // The bot continues only after the last open card of the batch.
      const last = !batch?.some((a) => a.id !== approvalId && a.status === "pending");
      setMessages((list) => {
        const decided = list.map((m) => ({
          ...m,
          approvals: m.approvals?.map((a) => (a.id === approvalId ? decidedApproval(a, answer) : a)),
        }));
        return last
          ? [...decided, { role: "assistant", content: "", error: null }]
          : decided;
      });
      await runTurn(chatId, { approvalId, answer });
      await refreshChats(agentId);
    },
    [agentId, chatId, messages, streaming, refreshChats, t],
  );

  // Lädt eine Datei hoch. „uploadTick“ sagt der Bibliothek, dass sie neu laden soll.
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

  const updateAgent = useCallback(async (id: string, patch: { name?: string; figure?: string }) => {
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
    liveChat.current = id;
    setStreaming(true);
    setActivity(null);
    try {
      await streamMessage(id, input, handlers(id), controller.signal);
    } catch (error) {
      const aborted = controller.signal.aborted;
      const message = aborted ? t("common.chat.aborted") : (error as Error).message;
      updateLive(id, (m) => ({ ...m, error: message }));
    } finally {
      setStreaming(false);
      setActivity(null);
      // Zwischendurch weg und wieder zurück: Die fertige Antwort kommt vom Server.
      if (liveChat.current === null && shownChat.current === id) void openChat(id);
      // Ist die Antwort fertig, darf der Chat wieder neu geladen werden.
      if (liveChat.current === id) liveChat.current = null;
    }
  }

  function handlers(id: string) {
    return {
      onText: (chunk: string) => {
        setActivity(null);
        updateLive(id, (m) => ({ ...m, content: m.content + chunk }));
      },
      onActivity: (text: string) => {
        if (liveChat.current === id) setActivity(text);
      },
      onConsult: (consult: Consult) =>
        updateLive(id, (m) => {
          const existing = m.consults ?? [];
          const found = existing.some((item) => item.id === consult.id);
          return {
            ...m,
            consults: found
              ? existing.map((item) => (item.id === consult.id ? consult : item))
              : [...existing, consult],
          };
        }),
      onApproval: (approval: Approval) =>
        updateLive(id, (m) => ({ ...m, approvals: [...(m.approvals ?? []), approval] })),
      onMedia: (item: MediaItem) =>
        updateLive(id, (m) => ({ ...m, media: [...(m.media ?? []), item] })),
    };
  }

  /** Change the growing answer, but only while its chat is still the one on screen. */
  function updateLive(id: string, change: (m: Message) => Message) {
    if (liveChat.current === id) setMessages((list) => withLast(list, change));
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
    openAgentChat,
    reloadChat,
    decide,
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

/** A new message moves the chat on: an undecided batch is closed and none of it runs. */
function expireApprovals(message: Message): Message {
  if (!message.approvals?.some((a) => a.status === "pending")) return message;
  return { ...message, approvals: message.approvals.map((a) => ({ ...a, status: "expired" })) };
}

/** Ändert nur die letzte Nachricht, also die, die gerade entsteht. */
function withLast(list: Message[], change: (m: Message) => Message): Message[] {
  if (list.length === 0) return list;
  return [...list.slice(0, -1), change(list[list.length - 1])];
}
