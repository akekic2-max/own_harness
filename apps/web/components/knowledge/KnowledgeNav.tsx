"use client";

import { Fragment } from "react";
import { useT, type MessageKey } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import {
  BotsIcon,
  CuratorIcon,
  DocumentsIcon,
  FachwissenIcon,
  FlagsIcon,
  GuidelinesIcon,
  OverviewIcon,
  PaletteIcon,
  RulesIcon,
  ToneIcon,
  TypeIcon,
} from "./icons";

export type SectionKey =
  | "overview"
  | "colors"
  | "fonts"
  | "tone"
  | "guidelines"
  | "rules"
  | "documents"
  | "fachwissen"
  | "meldungen"
  | "curator"
  | "bots";

type IconProps = { className?: string };

const ITEMS: {
  key: SectionKey;
  labelKey: MessageKey;
  Icon: React.ComponentType<IconProps>;
}[] = [
  { key: "overview", labelKey: "knowledge.nav.overview", Icon: OverviewIcon },
  { key: "colors", labelKey: "knowledge.nav.colors", Icon: PaletteIcon },
  { key: "fonts", labelKey: "knowledge.nav.fonts", Icon: TypeIcon },
  { key: "tone", labelKey: "knowledge.nav.tone", Icon: ToneIcon },
  { key: "guidelines", labelKey: "knowledge.nav.guidelines", Icon: GuidelinesIcon },
  { key: "rules", labelKey: "knowledge.nav.rules", Icon: RulesIcon },
  { key: "documents", labelKey: "knowledge.nav.documents", Icon: DocumentsIcon },
  { key: "fachwissen", labelKey: "knowledge.nav.fachwissen", Icon: FachwissenIcon },
  { key: "meldungen", labelKey: "knowledge.nav.meldungen", Icon: FlagsIcon },
  { key: "curator", labelKey: "knowledge.nav.curator", Icon: CuratorIcon },
  { key: "bots", labelKey: "knowledge.nav.bots", Icon: BotsIcon },
];

const ADMIN_SECTIONS: SectionKey[] = ["meldungen", "curator"];

export function KnowledgeNav({
  section,
  onSelect,
  openFlags = 0,
}: {
  section: SectionKey;
  onSelect: (section: SectionKey) => void;
  openFlags?: number;
}) {
  const { t } = useT();
  const me = useMe();
  // Meldungen und Kurator stammen aus fremden Chats und sind Sache des Admins.
  const items = ITEMS.filter((item) => me.is_admin || !ADMIN_SECTIONS.includes(item.key));
  return (
    <nav
      aria-label={t("knowledge.window.title")}
      className="min-w-0 lg:sticky lg:top-4 lg:w-52 lg:shrink-0 lg:self-start lg:rounded-2xl lg:border lg:border-stroke lg:bg-card lg:p-1.5"
    >
      <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
        {items.map((item, index) => {
          const active = section === item.key;
          const badge = item.key === "meldungen" && openFlags > 0 ? openFlags : null;
          return (
            <Fragment key={item.key}>
              {index === 1 && (
                <li
                  aria-hidden
                  className="my-1 shrink-0 self-stretch border-l border-stroke lg:my-1.5 lg:w-full lg:self-auto lg:border-t lg:border-l-0"
                />
              )}
              <li className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap lg:h-9 lg:w-full lg:justify-start lg:gap-2.5 lg:rounded-lg lg:border-0 lg:px-2.5 lg:py-0 ${
                    active
                      ? "border-transparent bg-active text-fg"
                      : "border-stroke bg-card text-fg-muted hover:bg-hover hover:text-fg lg:bg-transparent lg:hover:bg-hover"
                  }`}
                >
                  <item.Icon className="h-4 w-4 shrink-0" />
                  <span className="text-left lg:min-w-0 lg:flex-1 lg:truncate">
                    {t(item.labelKey)}
                  </span>
                  {badge !== null && (
                    <span
                      aria-label={t(
                        badge === 1
                          ? "knowledge.nav.openFlags.one"
                          : "knowledge.nav.openFlags.other",
                        { count: badge },
                      )}
                      className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-accent px-1 text-2xs leading-none font-semibold text-accent-fg tabular-nums"
                    >
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </button>
              </li>
            </Fragment>
          );
        })}
      </ul>
    </nav>
  );
}
