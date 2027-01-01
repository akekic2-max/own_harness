"use client";

import { useT, type MessageKey } from "@/lib/i18n";
import { pillTab } from "../ui";
import { DocumentsIcon, FachwissenIcon, PaletteIcon, RulesIcon } from "./icons";

export type SectionKey = "brand" | "rules" | "documents" | "learned";

type IconProps = { className?: string };

const ITEMS: {
  key: SectionKey;
  labelKey: MessageKey;
  Icon: React.ComponentType<IconProps>;
}[] = [
  { key: "brand", labelKey: "knowledge.nav.brand", Icon: PaletteIcon },
  { key: "rules", labelKey: "knowledge.nav.rules", Icon: RulesIcon },
  { key: "documents", labelKey: "knowledge.nav.documents", Icon: DocumentsIcon },
  { key: "learned", labelKey: "knowledge.nav.learned", Icon: FachwissenIcon },
];

/** Auswahl der Bereiche im Fenster „Wissen“, mit der Zahl offener Meldungen. */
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
  return (
    <nav
      aria-label={t("knowledge.window.title")}
      className="-ml-1 min-w-0"
    >
      {/* Der Innenabstand lässt Platz für den Rahmen beim Bedienen mit der Tastatur. */}
      <ul className="-m-1 flex gap-1 overflow-x-auto p-1">
        {ITEMS.map((item) => {
          const badge = item.key === "learned" && openFlags > 0 ? openFlags : null;
          return (
            <li key={item.key} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(item.key)}
                aria-current={section === item.key ? "page" : undefined}
                className={`gap-2 whitespace-nowrap ${pillTab}`}
              >
                <span className="text-left">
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
                    className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-success px-1 text-2xs leading-none font-semibold text-white dark:text-on-badge tabular-nums"
                  >
                    {badge > 99 ? "99+" : badge}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
