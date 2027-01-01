import { useEffect, useState } from "react";
import { api, type Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BaseRules } from "../BaseRules";
import { Section } from "./shared";
import { StatusText } from "../StatusText";
import { useSubmit } from "../useSubmit";

/** Anweisungen des Bots. Darunter stehen die Grundregeln, die für alle Bots gelten. */
export function InstructionsTab({ agent }: { agent: Agent }) {
  const { t, language } = useT();
  // Leer, bis geladen ist. Scheitert das Laden, bleibt das Feld gesperrt, sonst würde Speichern den
  // echten Text mit einem leeren überschreiben.
  const [instructions, setInstructions] = useState<string | null>(null);
  const [baseRules, setBaseRules] = useState("");
  const [customisedSections, setCustomisedSections] = useState<string[]>([]);
  const { saving, hint, setHint, submit } = useSubmit();

  useEffect(() => {
    let active = true;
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
      });
    return () => {
      active = false;
    };
  }, [agent.id, language]);

  function saveInstructions() {
    if (instructions === null) return;
    void submit(async () => {
      const saved = await api.saveInstructions(agent.id, instructions);
      setCustomisedSections(saved.customised_sections);
    }, t("agent.common.saved"));
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.instructions.note")}</p>
        <textarea
          value={instructions ?? ""}
          onChange={(event) => setInstructions(event.target.value)}
          rows={16}
          disabled={instructions === null}
          aria-label={t("agent.instructions.aria")}
          spellCheck={false}
          className="min-h-[50vh] w-full resize-y rounded-xl border border-transparent bg-field p-3 font-mono text-sm leading-relaxed focus-field"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={saveInstructions}
            disabled={saving || instructions === null}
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
