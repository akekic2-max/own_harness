"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import appLogo from "@/app/icon.png";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { AppsIcon, BookIcon, ChatIcon, CheckIcon, SettingsIcon, TargetIcon } from "./Icons";
import { pickedEntry } from "./ui";

// Der Name eines Symbols als Hinweis rechts neben der Leiste. Er erscheint sofort beim Drüberfahren und mit der
// Tab-Taste. „fixed“, weil die Leiste ihn sonst am Rand abschneidet. Die Höhe folgt trotzdem dem Symbol.
const railHint =
  "icon-rail:pointer-events-none icon-rail:fixed icon-rail:left-[calc(var(--rail-width)+0.375rem)] icon-rail:z-50 icon-rail:rounded-lg icon-rail:border icon-rail:border-stroke icon-rail:bg-raised icon-rail:px-2.5 icon-rail:py-1.5 icon-rail:text-xs icon-rail:font-medium icon-rail:whitespace-nowrap icon-rail:text-fg icon-rail:opacity-0 icon-rail:shadow-pop icon-rail:group-hover:opacity-100 icon-rail:group-focus-visible:opacity-100";

/** Bereiche, zwischen denen die Leiste wechselt. */
export type NavArea = "chats" | "knowledge" | "goals" | "approvals" | "apps";

/**
 * Schmale Leiste ganz links: oben das Logo und die Bereiche, unten Apps, Einstellungen und das Profil.
 * Sie hat denselben Ton wie das Menü daneben, damit die linke Seite ruhig wirkt. Nur ein feiner Strich
 * trennt die beiden.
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
      className="flex w-(--rail-width) shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-stroke py-5 [scrollbar-width:none]"
    >
      {/* Das Logo kommt direkt als Datei. So braucht der Server auf dem Gerät keine Bilder umzurechnen. */}
      <Image src={appLogo} alt="" unoptimized className="mb-4 h-10 w-10 shrink-0 icon-rail:h-9 icon-rail:w-9" />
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
      <RailItem
        current={false}
        onClick={onOpenSettings}
        icon={<SettingsIcon />}
        label={t("common.settings.title")}
      />
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t("common.sidebar.openSettingsAria", { owner })}
        className="group mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-profile text-xs font-semibold text-on-badge"
      >
        {owner.charAt(0).toUpperCase()}
        <span className={`hidden icon-rail:block ${railHint}`}>{owner}</span>
      </button>
    </nav>
  );
}

/**
 * Ein Symbol der Leiste. Seinen Namen zeigt es beim Drüberfahren. Auf dem Handy und ohne Maus steht er darunter,
 * damit niemand raten muss. Die Zahl zeigt, wie viel auf die Person wartet.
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
      aria-label={count > 0 ? `${props.label}, ${props.countLabel}` : props.label}
      className={`group relative flex h-13 w-19 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-fg-muted icon-rail:h-10 icon-rail:w-10 [&>svg]:size-5 hover:bg-hover hover:text-fg aria-[current=page]:text-fg ${pickedEntry}`}
    >
      {props.icon}
      <span className={`text-2xs leading-none font-medium ${railHint}`}>{props.label}</span>
      {count > 0 && (
        <span
          className="absolute top-0.5 right-3.5 icon-rail:-top-0.5 icon-rail:-right-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-count px-1 text-2xs leading-none font-semibold text-on-badge tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
