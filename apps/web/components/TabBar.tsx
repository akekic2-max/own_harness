"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Agent, Group } from "@/lib/api";
import { groupMembers } from "@/lib/conversations";
import { useT } from "@/lib/i18n";
import type { Tab } from "@/lib/useTabs";
import { Avatar, AvatarPair } from "./Avatar";
import { CloseIcon, PlusIcon } from "./Icons";
import { tabAction } from "./ui";

type Props = {
  tabs: Tab[];
  /** Der Tab, der zu sehen ist. */
  active: string;
  agents: Agent[];
  groups: Group[];
  onSelect: (tab: Tab) => void;
  onClose: (tab: Tab) => void;
  onNew: () => void;
  /** Die Knöpfe zum gezeigten Chat, ganz rechts. */
  children?: ReactNode;
};

/**
 * Zeile mit den offenen Chats und den Knöpfen dazu. Weil der Tab schon sagt, mit wem man schreibt, braucht der
 * Chat darunter am Computer keinen eigenen Kopf. Die Zeile ist nur da, solange ein Chat zu sehen ist. Im eigenen Fenster der App
 * ist sie zugleich der obere Rand: Rechts bleiben die Fensterknöpfe frei, und an der leeren Fläche lässt
 * sich das Fenster verschieben.
 */
export function TabBar(props: Props) {
  const { tabs, active, agents, groups } = props;
  const { t } = useT();
  const list = useRef<HTMLUListElement>(null);

  // Bei vielen Tabs lässt sich die Zeile schieben. Der gewählte soll immer zu sehen sein.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs]);

  function describe(tab: Tab): { label: string; hint: string; figure: ReactNode } | null {
    const group = groups.find((item) => item.id === tab.groupId);
    if (group) {
      const figure = <AvatarPair agents={groupMembers(group, agents)} size={24} />;
      return { label: group.title, hint: group.title, figure };
    }
    const agent = agents.find((item) => item.id === tab.agentId);
    if (!agent) return null;
    const chat = tab.title ?? t("common.chat.new");
    // Der Name reicht, solange ein Bot nur einen Tab hat. Sonst unterscheidet sie erst der Chat.
    const several = tabs.filter((item) => item.agentId === tab.agentId).length > 1;
    return {
      label: several ? chat : agent.name,
      hint: `${agent.name}: ${chat}`,
      figure: <Avatar agent={agent} size={24} />,
    };
  }

  return (
    <nav
      aria-label={t("common.tabs.label")}
      className="hidden h-(--tabs-height) shrink-0 items-center gap-1 pr-[calc(0.5rem+var(--window-buttons))] md:flex"
    >
      <ul ref={list} className="flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab) => {
          const text = describe(tab);
          return (
            text && (
              <TabItem
                key={tab.key}
                {...text}
                current={tab.key === active}
                onSelect={() => props.onSelect(tab)}
                onClose={tabs.length > 1 ? () => props.onClose(tab) : undefined}
              />
            )
          );
        })}
      </ul>
      <button
        type="button"
        onClick={props.onNew}
        className={tabAction}
      >
        <PlusIcon className="h-4.5 w-4.5" /> {t("common.chat.new")}
      </button>
      <div className="ml-auto flex shrink-0 items-center pl-4">{props.children}</div>
    </nav>
  );
}

/**
 * Ein Tab, immer so breit wie sein Name. Darum hat das Kreuz keinen eigenen Platz: Es erscheint beim
 * Drüberfahren über dem Rand. Ohne Maus gibt es das nicht, dort steht es am gewählten Tab neben dem Namen.
 * Nur lange Titel werden gekürzt. Der Rahmen für die Tastatur liegt innen, weil die flache Liste ihn außen
 * abschneiden würde.
 */
function TabItem(props: {
  label: string;
  hint: string;
  figure: ReactNode;
  current: boolean;
  onSelect: () => void;
  onClose?: () => void;
}) {
  const { t } = useT();
  return (
    <li className="group relative flex max-w-52 shrink-0 items-center">
      <button
        type="button"
        onClick={props.onSelect}
        aria-current={props.current ? "page" : undefined}
        title={props.hint}
        className={`flex h-9 w-full items-center justify-center gap-2 rounded-full pr-3.5 pl-2.5 text-base font-medium text-fg-muted hover:bg-hover hover:text-fg focus-visible:-outline-offset-2 aria-[current=page]:bg-picked aria-[current=page]:font-semibold aria-[current=page]:text-fg ${
          props.current && props.onClose ? "pointer-coarse:pr-7" : ""
        }`}
      >
        {props.figure}
        <span className="truncate">{props.label}</span>
      </button>
      {props.onClose && (
        <button
          type="button"
          onClick={props.onClose}
          aria-label={t("common.tabs.close", { title: props.hint })}
          title={t("common.close")}
          className={`absolute right-1.5 rounded-full bg-raised p-1.5 text-fg-muted opacity-0 shadow-control group-hover:opacity-100 hover:text-fg focus-visible:opacity-100 ${
            props.current ? "pointer-coarse:opacity-100" : ""
          }`}
        >
          <CloseIcon className="h-3 w-3" />
        </button>
      )}
    </li>
  );
}

/** Knopf rechts neben den Tabs. In schmalen Fenstern zeigt er nur sein Symbol. */
export function TabAction(props: {
  icon: ReactNode;
  text: string;
  /** Sagt genauer als der kurze Text, was der Klick tut. */
  label: string;
  /** Ob schon zu sehen ist, was der Klick öffnet und wieder schließt. */
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={props.label}
      aria-expanded={props.expanded}
      title={props.label}
      className={tabAction}
    >
      {props.icon}
      <span className="max-lg:hidden">{props.text}</span>
    </button>
  );
}
