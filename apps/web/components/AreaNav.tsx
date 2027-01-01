"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { AppsIcon, BookIcon, ChatIcon, CheckIcon, TargetIcon } from "./Icons";

/** Bereiche, zwischen denen man links wechselt. */
export type NavArea = "chats" | "knowledge" | "goals" | "approvals" | "apps";

/**
 * Die Bereiche der App, oben in der linken Spalte. Was auf die Person wartet, steht als Zahl dabei. Auf dem Handy
 * gibt es nur die Leiste unten, in einem schmalen Fenster am Computer fehlte sonst der Weg zu Zielen und Wissen.
 */
export function AreaNav(props: {
  /** In den Einstellungen ist keiner markiert. */
  current: NavArea | null;
  waitingGoals: number;
  pendingApprovals: number;
  onOpen: (area: NavArea) => void;
}) {
  const { t } = useT();
  const { current, waitingGoals, pendingApprovals, onOpen } = props;
  const item = (area: NavArea) => ({ current: area === current, onClick: () => onOpen(area) });
  return (
    <nav aria-label={t("common.sidebar.areas")} className="max-md:pointer-coarse:hidden">
      <AreaRow {...item("chats")} icon={<ChatIcon />} label={t("common.sidebar.chats")} />
      <AreaRow
        {...item("approvals")}
        icon={<CheckIcon />}
        label={t("common.sidebar.approvals")}
        count={pendingApprovals}
        countLabel={t("common.sidebar.approvals.count", { count: pendingApprovals })}
      />
      <AreaRow
        {...item("goals")}
        icon={<TargetIcon />}
        label={t("common.sidebar.goals")}
        count={waitingGoals}
        countLabel={t(
          waitingGoals === 1 ? "common.sidebar.waiting.one" : "common.sidebar.waiting.other",
          { count: waitingGoals },
        )}
      />
      <AreaRow {...item("knowledge")} icon={<BookIcon />} label={t("common.sidebar.knowledge")} />
      <AreaRow {...item("apps")} icon={<AppsIcon />} label={t("common.sidebar.apps")} />
    </nav>
  );
}

/** Ein Bereich mit Symbol und Namen. */
export function AreaRow(props: {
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
      className="flex h-9.5 w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium hover:bg-hover aria-[current=page]:bg-picked-area aria-[current=page]:font-semibold [&>svg]:size-5"
    >
      {props.icon}
      <span className="flex-1">{props.label}</span>
      {count > 0 && <span className="font-semibold tabular-nums">{count > 99 ? "99+" : count}</span>}
    </button>
  );
}
