"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  followAnswer,
  stopAnswer,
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
import { rememberHere } from "./perPc";
import { useRuns } from "./useRuns";

/** The bot that opens on the next start. */
export const LAST_AGENT = "lastAgent";

/** Die Antwort, die gleich entsteht. */
const EMPTY_ANSWER: Message = { role: "assistant", content: "", error: null };

const NOTHING_LOADED = { id: null, messages: [] };

/**
 * Meldet einen neuen Chat an den Tab, in dem er begonnen wurde. `shown` ist falsch, wenn man inzwischen
 * gewechselt hat und ihn hier niemand mehr anzeigt.
 */
type OnCreated = (chatId: string, shown: boolean) => void;

/** All state of the main screen: agents, the selected agent's chats and the open chat. */
export function useWorkspace() {
  const { t, language } = useT();
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ id: string | null; messages: Message[] }>(NOTHING_LOADED);
  const answers = useRuns<Message>({
    stored: api.messages,
    follow: (id, signal, onOpen) => followAnswer(id, handlers(id), signal, onOpen),
    begin: (stored) => [...stored, EMPTY_ANSWER],
    fail: (_id, list, reason) => withLast(list, (m) => ({ ...m, error: reason })),
    show: (id, list, ended) => {
      if (shownChat.current === id) setLoaded({ id, messages: list });
      if (!ended) return;
      // Der Bot kann dabei Dateien erstellt haben, und ein neuer Chat hat jetzt einen Titel.
      setLibraryTick((n) => n + 1);
      if (selectedAgent.current) refreshChats(selectedAgent.current).catch(() => {});
      refreshAgents().catch(() => {});
    },
  });
  const [libraryTick, setLibraryTick] = useState(0);
  const [loadError, setLoadError] = useState<MessageKey | null>(null);
  // Was zu sehen ist, auch für Antworten, die erst nach einem Wechsel eintreffen.
  const selectedAgent = useRef<string | null>(null);
  const shownChat = useRef<string | null>(null);
  // Zählt jeden Wechsel. Zwei leere Chats desselben Bots ließen sich sonst nicht unterscheiden.
  const visit = useRef(0);

  // Läuft im Chat eine Antwort, zählt ihr Verlauf. Der geladene kennt sie noch nicht.
  const run = chatId ? answers.runs[chatId] : undefined;
  const streaming = run !== undefined;
  const messages = run?.messages ?? (loaded.id === chatId ? loaded.messages : []);

  const showChat = useCallback((id: string | null) => {
    shownChat.current = id;
    setChatId(id);
  }, []);

  // Zeigt einen Bot mit einem seiner Chats, ohne Angabe mit einem leeren. Beides wechselt zusammen,
  // damit nie der Chat des einen Bots beim anderen steht.
  const show = useCallback(
    (agent: string | null, id: string | null = null) => {
      visit.current += 1;
      selectedAgent.current = agent;
      setAgentId(agent);
      showChat(id);
      if (!id) setLoaded(NOTHING_LOADED);
      else if (!answers.isRunning(id)) {
        // Einen Chat, den es nicht mehr gibt, ersetzt ein leerer.
        answers.open(id).catch(() => {
          if (shownChat.current === id) showChat(null);
        });
      }
    },
    [answers.isRunning, answers.open, showChat],
  );

  // Beim Start den zuletzt benutzten Bot öffnen, sonst den ersten.
  useEffect(() => {
    api
      .agents()
      .then((list) => {
        setAgents(list);
        const saved = localStorage.getItem(LAST_AGENT);
        if (list.some((a) => a.id === selectedAgent.current)) return;
        show(list.find((a) => a.id === saved)?.id ?? list[0]?.id ?? null);
      })
      .catch(() => setLoadError("common.error.serverConnection"));
  }, [language]);

  // Eine späte Antwort zählt nur, wenn der Bot noch ausgewählt ist.
  const refreshChats = useCallback(async (id: string) => {
    const list = await api.chats(id);
    if (selectedAgent.current === id) setChats(list);
  }, []);

  // Holt die Bots neu, damit die Liste links ihre letzte Nachricht kennt. Scheitert das, bleibt die alte
  // und die Antwort ist „null“.
  const refreshAgents = useCallback(async () => {
    const list = await api.agents().catch(() => null);
    if (list) setAgents(list);
    return list;
  }, [language]);

  // Holt den Chat neu, wenn außerhalb etwas passiert ist, etwa eine Entscheidung unter „Freigaben“.
  const reloadChat = useCallback(
    (id: string) => {
      if (shownChat.current === id && !answers.isRunning(id)) void answers.open(id);
    },
    [answers.isRunning, answers.open],
  );

  useEffect(() => {
    if (!agentId) return;
    rememberHere(LAST_AGENT, agentId);
    refreshChats(agentId).catch(() => setChats([]));
  }, [agentId, refreshChats]);

  const newChat = useCallback(() => show(selectedAgent.current), [show]);

  const deleteChat = useCallback(
    async (id: string) => {
      answers.drop(id);
      await api.deleteChat(id);
      if (id === shownChat.current) newChat();
      await Promise.all([agentId && refreshChats(agentId), refreshAgents()]);
    },
    [agentId, answers.drop, newChat, refreshChats, refreshAgents],
  );

  // Ein neuer Chat entsteht erst mit der ersten Nachricht oder Datei. So bleiben keine leeren
  // zurück.
  const ensureChat = useCallback(async (onCreated: OnCreated) => {
    if (chatId) return chatId;
    if (!agentId) throw new Error(t("common.error.noAgent"));
    const started = visit.current;
    const id = (await api.createChat(agentId)).id;
    // Wer inzwischen in einen anderen Tab gewechselt hat, bleibt dort.
    const shown = visit.current === started;
    if (shown) {
      setLoaded({ id, messages: [] });
      showChat(id);
    }
    onCreated(id, shown);
    return id;
  }, [agentId, chatId, showChat, t]);

  // Zeigt die Nachricht sofort an und füllt die leere Antwort darunter, während der Bot schreibt.
  const send = useCallback(
    async (text: string, files: Upload[], onCreated: OnCreated) => {
      if (!agentId || streaming) return;
      const id = await ensureChat(onCreated);
      const shown = files.length
        ? `${text}\n\n${t("common.chat.attachments", { files: files.map((f) => f.name).join(", ") })}`
        : text;
      const list: Message[] = [
        ...messages.map(expireApprovals),
        { role: "user", content: shown, error: null },
        EMPTY_ANSWER,
      ];
      await runTurn(id, list, { content: text, files: files.map((f) => f.path) });
    },
    [agentId, messages, streaming, ensureChat, t],
  );

  // Leert die letzte Antwort und lässt sie neu schreiben.
  const regenerate = useCallback(async () => {
    if (!chatId || streaming) return;
    const list = withLast(messages, () => EMPTY_ANSWER);
    await runTurn(chatId, list, { regenerate: true });
  }, [chatId, messages, streaming]);

  // Entscheidet über eine Freigabe. Erst nach der letzten offenen Karte kommt eine neue Antwort
  // dazu.
  const decide = useCallback(
    async (approvalId: string, answer: ApprovalDecision) => {
      if (!chatId || !agentId || streaming) return;
      const batch = messages.find((m) => m.approvals?.some((a) => a.id === approvalId))?.approvals;
      // The bot continues only after the last open card of the batch.
      const last = !batch?.some((a) => a.id !== approvalId && a.status === "pending");
      const decided = messages.map((m) => ({
        ...m,
        approvals: m.approvals?.map((a) => (a.id === approvalId ? decidedApproval(a, answer) : a)),
      }));
      const list: Message[] = last ? [...decided, EMPTY_ANSWER] : decided;
      await runTurn(chatId, list, { approvalId, answer });
    },
    [agentId, chatId, messages, streaming],
  );

  // Lädt eine Datei hoch. „libraryTick“ sagt der Bibliothek, dass sie neu laden soll.
  const attach = useCallback(
    async (file: File, onCreated: OnCreated) => {
      const saved = await api.upload(await ensureChat(onCreated), file);
      setLibraryTick((n) => n + 1);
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
    show(created.id);
    return created;
  }, [show]);

  const deleteAgent = useCallback(
    async (id: string) => {
      await api.deleteAgent(id);
      const list = await api.agents();
      setAgents(list);
      if (id === selectedAgent.current) show(list[0]?.id ?? null);
    },
    [show],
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
      if (id === agentId) chats.forEach((chat) => answers.drop(chat.id));
      await api.deleteAllChats(id);
      if (id === agentId) {
        newChat();
        await refreshChats(id);
      }
      await refreshAgents();
    },
    [agentId, answers.drop, chats, newChat, refreshChats, refreshAgents],
  );

  // Schreibt die Antwort in ihren eigenen Verlauf, egal welcher Chat gerade zu sehen ist.
  const runTurn = (id: string, start: Message[], input: TurnInput) =>
    answers.ask(id, start, (signal) => streamMessage(id, input, handlers(id), signal));

  function handlers(id: string) {
    return {
      onText: (chunk: string) => {
        answers.change(id, () => ({ activity: null }));
        updateAnswer(id, (m) => ({ ...m, content: m.content + chunk }));
      },
      onActivity: (text: string) => answers.change(id, () => ({ activity: text })),
      onConsult: (consult: Consult) =>
        updateAnswer(id, (m) => {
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
        updateAnswer(id, (m) => ({ ...m, approvals: [...(m.approvals ?? []), approval] })),
      onMedia: (item: MediaItem) =>
        updateAnswer(id, (m) => ({ ...m, media: [...(m.media ?? []), item] })),
    };
  }

  /** Change the growing answer of a chat. */
  function updateAnswer(id: string, change: (m: Message) => Message) {
    answers.change(id, (run) => ({ messages: withLast(run.messages, change) }));
  }

  return {
    agents,
    agent: agents.find((a) => a.id === agentId) ?? null,
    agentId,
    chats,
    chatId,
    messages,
    activity: run?.activity ?? null,
    loading: chatId !== null && !run && loaded.id !== chatId,
    streaming,
    /** So viele Antworten laufen gerade, auch in Chats, die nicht zu sehen sind. */
    running: Object.keys(answers.runs).length,
    libraryTick,
    loadError,
    show,
    reloadChat,
    refreshAgents,
    decide,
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
    stop: () => chatId && stopAnswer("chats", chatId),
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
