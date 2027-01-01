"use client";

import { useT } from "@/lib/i18n";
import { pillTab, pillTabs } from "../ui";

const SECTIONS = ["brand", "rules", "documents", "learned"] as const;

export type SectionKey = (typeof SECTIONS)[number];

/** Auswahl der Bereiche im Fenster „Wissen“. */
export function KnowledgeNav({
  section,
  onSelect,
}: {
  section: SectionKey;
  onSelect: (section: SectionKey) => void;
}) {
  const { t } = useT();
  return (
    <nav aria-label={t("knowledge.window.title")} className={`mb-6 ${pillTabs}`}>
      {SECTIONS.map((key) => (
        <button
          key={key}
          type="button"
          onClick={() => onSelect(key)}
          aria-current={section === key ? "page" : undefined}
          className={pillTab}
        >
          {t(`knowledge.nav.${key}`)}
        </button>
      ))}
    </nav>
  );
}
