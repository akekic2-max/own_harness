"use client";

import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { SectionBlock, StatusText, primaryButton, type HintState } from "./shared";

export type RulesPageProps = {
  rules: string;
  loading: boolean;
  saving: boolean;
  hint: HintState;
  onRulesChange: (value: string) => void;
  onSave: () => void;
};

/** Feste Regeln für alle Bots. Lesen kann sie jeder, ändern nur der Admin. */
export function RulesPage({
  rules,
  loading,
  saving,
  hint,
  onRulesChange,
  onSave,
}: RulesPageProps) {
  const { t } = useT();
  const { is_admin: canEdit } = useMe();
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <SectionBlock label={t("knowledge.rules.title")}>
        <div className="space-y-3">
          <p className="text-sm text-fg-muted">{t("knowledge.rules.description")}</p>
          <textarea
            value={rules}
            onChange={(event) => onRulesChange(event.target.value)}
            rows={14}
            disabled={loading}
            readOnly={!canEdit}
            aria-label={t("knowledge.rules.title")}
            spellCheck={false}
            className="min-h-[45vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
          />
          <div className="flex items-center gap-3">
            {canEdit && (
              <button
                type="button"
                onClick={onSave}
                disabled={saving || loading}
                className={primaryButton}
              >
                {saving ? t("knowledge.rules.saving") : t("knowledge.shared.save")}
              </button>
            )}
            <StatusText hint={hint} />
          </div>
        </div>
      </SectionBlock>

      <aside className="h-fit rounded-2xl border border-stroke bg-card p-4 lg:mt-7">
        <h2 className="text-sm font-medium">{t("knowledge.rules.tipsTitle")}</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-fg-muted">
          <li>{t("knowledge.rules.tipBullets")}</li>
          <li>{t("knowledge.rules.tipPerLine")}</li>
          <li>{t("knowledge.rules.tipConcrete")}</li>
        </ul>
      </aside>
    </div>
  );
}
