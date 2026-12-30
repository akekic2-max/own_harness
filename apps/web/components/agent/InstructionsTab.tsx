import { useEffect, useState } from "react";
import { api, type Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BaseRules } from "../BaseRules";
import { Section, StatusText, type Hint } from "./shared";

/** Anweisungen des Bots. Darunter stehen die Grundregeln, die für alle Bots gelten. */
export function InstructionsTab({ agent }: { agent: Agent }) {
  const { t, language } = useT();
  const [instructions, setInstructions] = useState("");
  const [baseRules, setBaseRules] = useState("");
  const [customisedSections, setCustomisedSections] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .instructions(agent.id)
      .then((data) => {
        if (!active) return;
        setInstructions(data.content);
        setBaseRules(data.base_rules);
        setCustomisedSections(data.customised_sections);
        setHint(null);
      })
      .catch((error: unknown) => {
        if (active) setHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agent.id, language]);

  async function saveInstructions() {
    setSaving(true);
    setHint(null);
    try {
      const saved = await api.saveInstructions(agent.id, instructions);
      setCustomisedSections(saved.customised_sections);
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.instructions.note")}</p>
        <textarea
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          rows={16}
          disabled={loading}
          aria-label={t("agent.instructions.aria")}
          spellCheck={false}
          className="min-h-[50vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void saveInstructions()}
            disabled={saving || loading}
            className="btn-primary"
          >
            {saving ? t("agent.common.saving") : t("agent.common.save")}
          </button>
          <StatusText hint={hint} />
        </div>
        {baseRules && <BaseRules rules={baseRules} customised={customisedSections} />}
      </div>
    </Section>
  );
}
