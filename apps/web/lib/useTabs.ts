"use client";

import { useEffect, useRef, useState } from "react";
import { rememberHere } from "./perPc";

/** Was gerade zu sehen ist: ein Gruppenchat oder ein Bot mit einem Chat. Ohne Chat ist er noch leer. */
export type Place = { agentId: string | null; chatId: string | null; groupId: string | null };

/** Ein Chat mit einem Bot, ohne Angabe ein leerer. */
export const chatPlace = (agentId: string | null, chatId: string | null = null): Place => ({
  agentId,
  chatId,
  groupId: null,
});

/** Ein offener Tab. Den Titel merkt er sich, denn geladen sind nur die Chats des gewählten Bots. */
export type Tab = Place & { key: string; title: string | null };

type Tabs = { tabs: Tab[]; active: string };

const KEY = "tabs";

/**
 * Die offenen Tabs. Der aktive Tab folgt dem, was zu sehen ist, egal ob man es über die Liste, die
 * Freigaben oder einen neuen Bot erreicht hat. Wer etwas öffnet, muss die Tabs darum nicht kennen.
 *
 * `ready` ist wahr, sobald Bots und Gruppen geladen sind. Dann kommen die Tabs vom letzten Mal zurück.
 */
export function useTabs(options: {
  place: Place;
  ready: boolean;
  exists: (tab: Tab) => boolean;
  chatTitles: { id: string; title: string }[];
  onOpen: (place: Place) => void;
}) {
  const { place, ready, exists, chatTitles, onOpen } = options;
  const [state, setState] = useState<Tabs>({ tabs: [], active: "" });
  // Beim Löschen vergeht Zeit. Danach zählt der neueste Stand, nicht der vom Klick.
  const latest = useRef(state);
  const restored = useRef(false);

  function save(next: Tabs) {
    latest.current = next;
    setState(next);
    rememberHere(KEY, JSON.stringify(next));
  }

  // Holt beim ersten Mal die gespeicherten Tabs zurück. Danach zieht der aktive Tab bei jedem Wechsel nach.
  useEffect(() => {
    if (!ready) return;
    if (!restored.current) {
      restored.current = true;
      const saved = loadTabs();
      const tabs = saved.tabs.filter(exists);
      latest.current = { tabs, active: saved.active };
      const active = tabs.find((tab) => tab.key === saved.active);
      // Nach der Einrichtung soll der neue Bot zu sehen sein, nicht der Tab von früher.
      if (active && (active.groupId || active.agentId === place.agentId)) {
        save(latest.current);
        onOpen(active);
        return;
      }
    }
    save(follow(latest.current, place));
  }, [ready, place.agentId, place.chatId, place.groupId]);

  // Übernimmt neue Titel, etwa nach der ersten Nachricht oder dem Umbenennen eines Chats.
  useEffect(() => {
    const { tabs, active } = latest.current;
    const titles = new Map(chatTitles.map((chat) => [chat.id, chat.title]));
    const isNew = (tab: Tab) => titleOf(tab, titles) !== tab.title;
    if (!tabs.some(isNew)) return;
    save({ tabs: tabs.map((tab) => ({ ...tab, title: titleOf(tab, titles) })), active });
  }, [chatTitles, state.tabs]);

  function activate(tab: Tab) {
    save({ ...latest.current, active: tab.key });
    onOpen(tab);
  }

  /** Öffnet einen neuen Tab hinter allen anderen. */
  function add(where: Place) {
    const tab = newTab(where);
    save({ tabs: [...latest.current.tabs, tab], active: tab.key });
    onOpen(tab);
  }

  /**
   * Trägt einen neuen Chat in den Tab ein, in dem er begonnen wurde, auch wenn man inzwischen in einem anderen
   * ist. Zeigt der Tab inzwischen etwas anderes, bleibt es dabei. Ist man schon wieder zurück,
   * wird der Chat gleich geöffnet, außer er ist ohnehin zu sehen (`shown`).
   */
  function fill(key: string, { agentId, chatId }: Place, shown: boolean) {
    const { tabs, active } = latest.current;
    const empty = tabs.find((tab) => tab.key === key && tab.agentId === agentId && !tab.chatId);
    if (!empty) return;
    const filled = { ...empty, chatId };
    save({ tabs: tabs.map((tab) => (tab === empty ? filled : tab)), active });
    if (key === active && !shown) onOpen(filled);
  }

  /** Schließt Tabs. War der aktive dabei, rückt sein Nachbar nach. Einer bleibt immer offen. */
  function close(which: (tab: Tab) => boolean) {
    const { tabs, active } = latest.current;
    const left = tabs.filter((tab) => !which(tab));
    if (left.length === tabs.length) return;
    // Wurden alle geschlossen, etwa mit ihrem Bot, zeigt der aktive gleich, was stattdessen zu sehen ist.
    if (left.length === 0) return save({ tabs: tabs.filter((tab) => tab.key === active), active });
    if (left.some((tab) => tab.key === active)) return save({ tabs: left, active });
    const leftWithActive = tabs.filter((tab) => !which(tab) || tab.key === active);
    const index = leftWithActive.findIndex((tab) => tab.key === active);
    const next = left[Math.min(index, left.length - 1)];
    save({ tabs: left, active: next.key });
    onOpen(next);
  }

  return { ...state, activate, add, fill, close };
}

const samePlace = (a: Place, b: Place) =>
  a.agentId === b.agentId && a.chatId === b.chatId && a.groupId === b.groupId;

const newTab = (place: Place): Tab => ({ ...place, key: `${Date.now()}-${Math.random()}`, title: null });

const titleOf = (tab: Tab, titles: Map<string, string>) =>
  tab.chatId ? (titles.get(tab.chatId) ?? tab.title) : null;

/** Ist das Ziel schon in einem Tab offen, wird dieser aktiv. Sonst zeigt es der aktive Tab. */
function follow({ tabs, active }: Tabs, place: Place): Tabs {
  const current = tabs.find((tab) => tab.key === active);
  if (current && samePlace(current, place)) return { tabs, active };
  const open = tabs.find((tab) => samePlace(tab, place));
  if (open) return { tabs, active: open.key };
  if (!current) {
    const tab = newTab(place);
    return { tabs: [...tabs, tab], active: tab.key };
  }
  const moved = { ...current, ...place, title: null };
  return { tabs: tabs.map((tab) => (tab === current ? moved : tab)), active };
}

/** Die Tabs vom letzten Mal. Ist die Angabe beschädigt, geht es ohne sie los. */
export function loadTabs(): Tabs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "") as Tabs;
    if (Array.isArray(saved.tabs)) return saved;
  } catch {
    // Beim ersten Start gibt es noch keine.
  }
  return { tabs: [], active: "" };
}
