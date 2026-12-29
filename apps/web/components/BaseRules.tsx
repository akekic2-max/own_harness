import { useT } from "@/lib/i18n";
import { ChevronIcon } from "./Icons";
import { Markdown } from "./Markdown";

/**
 * Die Grundregeln aller Bots zum Lesen. Behandeln die Anweisungen dasselbe Thema in einem eigenen
 * Abschnitt, steht darüber ein Hinweis, weil sich beides widersprechen kann.
 */
export function BaseRules({ rules, customised }: { rules: string; customised: string[] }) {
  const { t } = useT();
  return (
    <div className="space-y-3">
      {customised.length > 0 && (
        <p className="text-sm text-warning">
          {t("agent.baseRules.customised", { sections: customised.join(", ") })}
        </p>
      )}
      <details className="group rounded-xl surface px-4 py-3 text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <span className="font-medium">{t("agent.baseRules.title")}</span>
          <ChevronIcon className="ml-auto h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform group-open:rotate-180" />
        </summary>
        <p className="mt-2 mb-3 text-fg-muted">{t("agent.baseRules.note")}</p>
        <Markdown text={rules} />
      </details>
    </div>
  );
}
