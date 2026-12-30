"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { Agent, Group } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { Tab } from "@/lib/useTabs";
import { Avatar, AvatarStack } from "./Avatar";
import { CloseIcon, PlusIcon } from "./Icons";

type Props = {
  tabs: Tab[];
  /** Der Tab, der zu sehen ist. Leer, solange ein anderer Bereich darüberliegt. */
  shown: string | null;
  agents: Agent[];
  groups: Group[];
  onSelect: (tab: Tab) => void;
  onClose: (tab: Tab) => void;
  onNew: () => void;
};

/**
 * Zeile mit den offenen Chats. Im eigenen Fenster der App ist sie zugleich der obere Rand: Rechts
 * bleiben die Fensterknöpfe frei, und an der leeren Fläche lässt sich das Fenster verschieben. Sie ragt
 * einen Pixel über die Chatfläche, damit der gewählte Tab deren obere Linie verdeckt. Der Rand links und rechts
 * in der Liste lässt Platz für seine Füße.
 */
export function TabBar(props: Props) {
  const { tabs, shown, agents, groups } = props;
  const { t } = useT();
  const list = useRef<HTMLUListElement>(null);

  // Bei vielen Tabs lässt sich die Zeile schieben. Der gewählte soll immer zu sehen sein.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shown, tabs.length]);

  function describe(tab: Tab): { label: string; hint: string; figure: ReactNode } | null {
    const group = groups.find((item) => item.id === tab.groupId);
    if (group) {
      const members = agents.filter((agent) => group.members.includes(agent.id));
      const figure = <AvatarStack agents={members} max={2} />;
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
      figure: <Avatar agent={agent} size="xs" />,
    };
  }

  return (
    <nav
      aria-label={t("common.tabs.label")}
      className="relative z-1 -mb-px flex h-[calc(var(--tabs-height)+1px)] shrink-0 items-center gap-1 pr-[calc(0.5rem+var(--window-buttons))] pl-4"
    >
      <ul ref={list} className="flex h-full min-w-0 gap-1 overflow-x-auto px-2 [scrollbar-width:none]">
        {tabs.map((tab) => {
          const text = describe(tab);
          return (
            text && (
              <TabItem
                key={tab.key}
                {...text}
                current={tab.key === shown}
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
        aria-label={t("common.tabs.new")}
        title={t("common.tabs.new")}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-hover hover:text-fg"
      >
        <PlusIcon />
      </button>
    </nav>
  );
}

/**
 * Ein Tab. Der gewählte geht ohne Linie in die Chatfläche über, so gehören beide sichtbar zusammen. Das
 * Kreuz steht immer am gewählten, bei den anderen erst beim Drüberfahren.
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
    <li className="group relative isolate flex w-48 min-w-36 shrink items-center">
      {props.current && <span aria-hidden className="tab-shape" />}
      <button
        type="button"
        onClick={props.onSelect}
        aria-current={props.current ? "page" : undefined}
        title={props.hint}
        className="flex h-8 w-full scroll-mx-2 items-center gap-2 rounded-lg pr-7 pl-2 text-left text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-transparent aria-[current=page]:text-fg"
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
          className={`absolute right-1.5 rounded-md p-1 text-fg-subtle group-hover:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100 ${
            props.current ? "" : "opacity-0"
          }`}
        >
          <CloseIcon className="h-3 w-3" />
        </button>
      )}
    </li>
  );
}
