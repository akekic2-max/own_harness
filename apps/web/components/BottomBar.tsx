"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { ChatIcon, CheckIcon, SettingsIcon } from "./Icons";

/** Die Bereiche, zwischen denen man auf dem Handy unten wechselt. */
export type PhoneArea = "chats" | "approvals" | "settings";

/** Leiste am unteren Rand des Handys. Sie ersetzt dort die Bereiche und die Einstellungen der Spalte links. */
export function BottomBar(props: {
  current: PhoneArea;
  pendingApprovals: number;
  onOpen: (area: PhoneArea) => void;
}) {
  const { t } = useT();
  const count = props.pendingApprovals;
  const item = (area: PhoneArea) => ({
    current: area === props.current,
    onClick: () => props.onOpen(area),
  });
  return (
    <nav
      aria-label={t("common.sidebar.areas")}
      className="fixed inset-x-0 bottom-0 z-40 flex h-(--bottom-bar-height) items-start gap-1 bg-chrome px-3 pt-1.5 md:hidden"
    >
      <Item {...item("chats")} icon={<ChatIcon />} label={t("common.sidebar.chats")} />
      <Item
        {...item("approvals")}
        icon={<CheckIcon />}
        label={t("common.sidebar.approvals")}
        count={count}
        countLabel={t("common.sidebar.approvals.count", { count })}
      />
      <Item {...item("settings")} icon={<SettingsIcon />} label={t("common.settings.title")} />
    </nav>
  );
}

/** Ein Bereich: Symbol, darunter der Name und daneben, wie viel wartet. */
function Item(props: {
  icon: ReactNode;
  label: string;
  current: boolean;
  onClick: () => void;
  count?: number;
  countLabel?: string;
}) {
  const count = props.count ?? 0;
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-current={props.current ? "page" : undefined}
      aria-label={count > 0 ? `${props.label}, ${props.countLabel}` : props.label}
      className="flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-medium text-fg-muted aria-[current=page]:bg-picked-area aria-[current=page]:font-semibold aria-[current=page]:text-fg [&_svg]:size-5"
    >
      <span className="relative">
        {props.icon}
        {count > 0 && (
          <span className="absolute -top-1 left-full ml-1 text-sm font-semibold text-fg tabular-nums">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </span>
      <span className="max-w-full truncate px-1">{props.label}</span>
    </button>
  );
}
