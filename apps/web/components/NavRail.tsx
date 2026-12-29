"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { AppsIcon, BookIcon, ChatIcon, CheckIcon, SettingsIcon, TargetIcon } from "./Icons";

/** Bereiche, zwischen denen die Leiste wechselt. */
export type NavArea = "chats" | "knowledge" | "goals" | "approvals" | "apps";

/**
 * Schmale Leiste ganz links: oben die Bereiche, unten Apps, Einstellungen und das Profil. Sie steht
 * getrennt von den Bots, damit deren Liste ruhig bleibt.
 */
export function NavRail(props: {
  current: NavArea;
  waitingGoals: number;
  pendingApprovals: number;
  onOpen: (area: NavArea) => void;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const { name: owner } = useMe();
  const { current, waitingGoals, pendingApprovals, onOpen, onOpenSettings } = props;
  const item = (area: NavArea) => ({ current: area === current, onClick: () => onOpen(area) });
  return (
    <nav
      aria-label={t("common.sidebar.areas")}
      className="flex h-full w-(--rail-width) shrink-0 flex-col gap-1 overflow-y-auto border-r border-stroke bg-chrome px-1.5 py-3 [scrollbar-width:none]"
    >
      <RailItem {...item("chats")} icon={<ChatIcon />} label={t("common.sidebar.chats")} />
      <RailItem {...item("knowledge")} icon={<BookIcon />} label={t("common.sidebar.knowledge")} />
      <RailItem
        {...item("goals")}
        icon={<TargetIcon />}
        label={t("common.sidebar.goals")}
        count={waitingGoals}
        countLabel={t(
          waitingGoals === 1 ? "common.sidebar.waiting.one" : "common.sidebar.waiting.other",
          { count: waitingGoals },
        )}
      />
      <RailItem
        {...item("approvals")}
        icon={<CheckIcon />}
        label={t("common.sidebar.approvals")}
        count={pendingApprovals}
        countLabel={t("common.sidebar.approvals.count", { count: pendingApprovals })}
      />
      <span className="flex-1" />
      <RailItem {...item("apps")} icon={<AppsIcon />} label={t("common.sidebar.apps")} />
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t("common.settings.title")}
        title={t("common.settings.title")}
        className="flex h-10 w-full shrink-0 items-center justify-center rounded-xl text-fg-muted hover:bg-hover hover:text-fg"
      >
        <SettingsIcon />
      </button>
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t("common.sidebar.openSettingsAria", { owner })}
        title={owner}
        className="mx-auto mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-fg"
      >
        {owner.charAt(0).toUpperCase()}
      </button>
    </nav>
  );
}

/**
 * Ein Bereich: Symbol mit Namen darunter. Die Zahl zeigt, wie viel auf die Person wartet, darum hat
 * sie dieselbe Farbe wie „wartet auf dich“ beim Bot.
 */
function RailItem(props: {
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
      className="relative flex w-full shrink-0 flex-col items-center gap-1 rounded-xl py-2 text-2xs font-medium text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-active aria-[current=page]:text-fg"
    >
      {props.icon}
      {props.label}
      {count > 0 && (
        <span
          aria-label={props.countLabel}
          className="absolute top-0 left-[calc(50%+4px)] inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning px-1 leading-none font-semibold text-chrome tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
