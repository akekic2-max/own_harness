"use client";

import { SectionBlock, StatusText, primaryButton, type HintState } from "./shared";

export type RulesPageProps = {
  rules: string;
  loading: boolean;
  saving: boolean;
  hint: HintState;
  onRulesChange: (value: string) => void;
  onSave: () => void;
};

export function RulesPage({
  rules,
  loading,
  saving,
  hint,
  onRulesChange,
  onSave,
}: RulesPageProps) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <SectionBlock label="Unternehmensregeln">
        <div className="space-y-3">
          <p className="text-sm text-fg-muted">
            Feste Regeln, die jeder Agent bei jedem Gespräch beachtet, z. B. Tonalität, No-Gos,
            Freigaben. Agents können sie nicht ändern.
          </p>
          <textarea
            value={rules}
            onChange={(event) => onRulesChange(event.target.value)}
            rows={14}
            disabled={loading}
            aria-label="Unternehmensregeln"
            spellCheck={false}
            className="min-h-[45vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onSave}
              disabled={saving || loading}
              className={primaryButton}
            >
              {saving ? "Speichert …" : "Speichern"}
            </button>
            <StatusText hint={hint} />
          </div>
        </div>
      </SectionBlock>

      <aside className="h-fit rounded-2xl border border-stroke bg-card p-4 lg:mt-7">
        <h2 className="text-sm font-medium">So schreibst du gute Regeln</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-fg-muted">
          <li>Kurze Stichpunkte</li>
          <li>Eine Regel pro Zeile</li>
          <li>Konkret statt allgemein</li>
        </ul>
      </aside>
    </div>
  );
}
