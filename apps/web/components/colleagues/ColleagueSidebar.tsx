"use client";

import type { ReactNode } from "react";
import type { TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { AreaRow } from "../AreaNav";
import { Avatar } from "../Avatar";
import { BackIcon, BookIcon, HomeIcon, TargetIcon } from "../Icons";
import { sectionHeading } from "../ui";

/** Bereiche, die es auch im Workspace einer anderen Person gibt. */
export type ColleagueArea = "overview" | "goals" | "knowledge";

/**
 * Die Spalte links, solange man im Workspace einer anderen Person ist. Ziele und Wissen gehören allen, Chats und
 * Freigaben fehlen, weil sie nur die Person selbst sieht.
 */
export function ColleagueSidebar(props: {
  workspace: TeamWorkspace;
  /** In den Einstellungen ist keiner markiert. */
  current: ColleagueArea | null;
  onOpen: (area: ColleagueArea) => void;
  onOpenChat: (agentId: string) => void;
  onBack: () => void;
  /** Der Fuß mit Name und Einstellungen, derselbe wie im eigenen Workspace. */
  footer: ReactNode;
}) {
  const { t } = useT();
  const usable = props.workspace.bots.filter((bot) => bot.usable);
  const item = (area: ColleagueArea) => ({
    current: area === props.current,
    onClick: () => props.onOpen(area),
  });
  return (
    <div className="flex h-full w-full min-w-0 flex-col px-3 pt-[calc(0.875rem+var(--top-gap))] md:w-(--sidebar-width) md:pt-[calc(0.875rem+var(--mac-buttons-height))]">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pb-3 [scrollbar-width:none]">
        <AreaRow
          icon={<BackIcon />}
          label={t("common.workspaces.back")}
          current={false}
          onClick={props.onBack}
        />
        <nav aria-label={t("common.sidebar.areas")} className="space-y-0.5">
          <AreaRow {...item("overview")} icon={<HomeIcon />} label={t("common.workspaces.overview")} />
          <AreaRow {...item("goals")} icon={<TargetIcon />} label={t("common.sidebar.goals")} />
          <AreaRow {...item("knowledge")} icon={<BookIcon />} label={t("common.sidebar.knowledge")} />
        </nav>
        {usable.length > 0 && (
          <section>
            <h2 className={sectionHeading}>{t("common.workspaces.shared")}</h2>
            {usable.map((bot) => (
              <button
                key={bot.id}
                type="button"
                onClick={() => props.onOpenChat(bot.id)}
                className="flex h-15 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-hover"
              >
                <Avatar agent={bot} size={44} />
                <span className="min-w-0">
                  <span className="block truncate text-base leading-tight font-semibold">{bot.name}</span>
                  <span className="block truncate text-sm text-fg-muted">{bot.template.tagline}</span>
                </span>
              </button>
            ))}
          </section>
        )}
      </div>
      {props.footer}
    </div>
  );
}
