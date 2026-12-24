"use client";

import { useCallback, useState } from "react";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { CuratorPage } from "./CuratorPage";
import { FachwissenPage } from "./FachwissenPage";
import { FlagsPage } from "./FlagsPage";

/** What the bots learned about the company, and for the admin how it is maintained. */
export function LearnedPage({
  onOpenFlags,
  onFlagsChanged,
}: {
  onOpenFlags: (count: number) => void;
  onFlagsChanged: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  return (
    <div className="space-y-10">
      <section>
        <h2 className="mb-1 text-base font-semibold">{t("knowledge.learned.facts")}</h2>
        <FachwissenPage refreshKey={version} />
      </section>

      {/* Meldungen und Pflege stammen aus Chats und sind deshalb Sache des Admins. */}
      {me.is_admin && (
        <>
          <section>
            <h2 className="mb-3 text-base font-semibold">{t("knowledge.learned.flags")}</h2>
            <FlagsPage refreshKey={version} onChanged={onFlagsChanged} />
          </section>
          <section>
            <h2 className="mb-1 text-base font-semibold">{t("knowledge.learned.care")}</h2>
            <p className="mb-4 text-sm text-fg-muted">{t("knowledge.learned.careHint")}</p>
            <CuratorPage onOpenFlags={onOpenFlags} onKnowledgeChanged={reload} />
          </section>
        </>
      )}
    </div>
  );
}
