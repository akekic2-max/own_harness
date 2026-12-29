"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import appLogo from "@/app/icon.png";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { AppsIcon, BookIcon, ChatIcon, CheckIcon, SettingsIcon, TargetIcon } from "./Icons";

/** Bereiche, zwischen denen die Leiste wechselt. */
export type NavArea = "chats" | "knowledge" | "goals" | "approvals" | "apps";

/**
 * Schmale Leiste ganz links: oben das Logo und die Bereiche, unten Apps, Einstellungen und das Profil.
 * Sie ist ein eigener Block mit runden Ecken, damit die Liste der Bots daneben ruhig bleibt.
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
      className="my-(--frame-gap) ml-(--frame-gap) flex w-(--rail-width) shrink-0 flex-col items-center gap-1.5 overflow-y-auto rounded-2xl bg-rail py-3 [scrollbar-width:none]"
    >
      {/* Das Logo ist klein, darum braucht es keine verkleinerte Fassung vom Server. */}
      <Image src={appLogo} alt="" unoptimized className="mb-4 h-10 w-10 shrink-0" />
      <RailItem {...item("chats")} icon={<ChatIcon className={railIcon} />} label={t("common.sidebar.chats")} />
      <RailItem {...item("knowledge")} icon={<BookIcon className={railIcon} />} label={t("common.sidebar.knowledge")} />
      <RailItem
        {...item("goals")}
        icon={<TargetIcon className={railIcon} />}
        label={t("common.sidebar.goals")}
        count={waitingGoals}
        countLabel={t(
          waitingGoals === 1 ? "common.sidebar.waiting.one" : "common.sidebar.waiting.other",
          { count: waitingGoals },
        )}
      />
      <RailItem
        {...item("approvals")}
        icon={<CheckIcon className={railIcon} />}
        label={t("common.sidebar.approvals")}
        count={pendingApprovals}
        countLabel={t("common.sidebar.approvals.count", { count: pendingApprovals })}
      />
      <span className="flex-1" />
      <RailItem {...item("apps")} icon={<AppsIcon className={railIcon} />} label={t("common.sidebar.apps")} />
      <RailItem
        current={false}
        onClick={onOpenSettings}
        icon={<SettingsIcon className={railIcon} />}
        label={t("common.settings.title")}
      />
      <button
        type="button"
        onClick={onOpenSettings}
        aria-label={t("common.sidebar.openSettingsAria", { owner })}
        title={owner}
        className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-profile text-xs font-semibold text-on-badge"
      >
        {owner.charAt(0).toUpperCase()}
      </button>
    </nav>
  );
}

// Ohne Namen darunter dürfen die Symbole etwas größer sein als sonst.
const railIcon = "h-5 w-5";

/**
 * Ein Symbol der Leiste. Sein Name erscheint beim Drüberfahren und wird Vorleseprogrammen genannt. Die
 * Zahl zeigt, wie viel auf die Person wartet.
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
      title={props.label}
      className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-fg-muted hover:bg-hover hover:text-fg aria-[current=page]:bg-picked aria-[current=page]:text-fg aria-[current=page]:shadow-picked"
    >
      {props.icon}
      {count > 0 && (
        <span
          className="absolute top-0.5 right-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-count px-1 text-2xs leading-none font-semibold text-on-badge tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
