"use client";

import { Fragment } from "react";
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
  label: string;
  Icon: React.ComponentType<IconProps>;
}[] = [
  { key: "overview", label: "Übersicht", Icon: OverviewIcon },
  { key: "colors", label: "Farben", Icon: PaletteIcon },
  { key: "fonts", label: "Schriften", Icon: TypeIcon },
  { key: "tone", label: "Tonalität", Icon: ToneIcon },
  { key: "guidelines", label: "Richtlinien", Icon: GuidelinesIcon },
  { key: "rules", label: "Regeln", Icon: RulesIcon },
  { key: "documents", label: "Dokumente", Icon: DocumentsIcon },
  { key: "fachwissen", label: "Fachwissen", Icon: FachwissenIcon },
  { key: "meldungen", label: "Meldungen", Icon: FlagsIcon },
  { key: "curator", label: "Curator", Icon: CuratorIcon },
  { key: "bots", label: "Bots", Icon: BotsIcon },
];

export function KnowledgeNav({
  section,
  onSelect,
  openFlags = 0,
}: {
  section: SectionKey;
  onSelect: (section: SectionKey) => void;
  openFlags?: number;
}) {
  return (
    <nav
      aria-label="Wissen & Marke"
      className="min-w-0 lg:sticky lg:top-4 lg:w-52 lg:shrink-0 lg:self-start lg:rounded-xl lg:border lg:border-stroke lg:bg-card lg:p-2"
    >
      <ul className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
        {ITEMS.map((item, index) => {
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
                  className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap lg:w-full lg:justify-start lg:gap-2 lg:rounded-lg lg:border-0 lg:px-2.5 lg:py-2 ${
                    active
                      ? "border-transparent bg-active text-fg"
                      : "border-stroke bg-card text-fg-muted hover:bg-hover hover:text-fg"
                  }`}
                >
                  <item.Icon className="h-4 w-4 shrink-0" />
                  <span className="text-left lg:min-w-0 lg:flex-1 lg:truncate">{item.label}</span>
                  {badge !== null && (
                    <span
                      aria-label={`${badge} offene ${badge === 1 ? "Meldung" : "Meldungen"}`}
                      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-fg"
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
