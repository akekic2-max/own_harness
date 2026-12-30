import { useState } from "react";
import { useT } from "@/lib/i18n";
import { Section, StatusText, type Hint } from "./shared";

type Props = {
  name: string;
  onNameChange: (name: string) => void;
  onRename: (name: string) => Promise<unknown>;
};

/** Name des Bots. Den Text hält das Fenster, damit er schon beim Tippen oben erscheint. */
export function NameSection(props: Props) {
  const { t } = useT();
  const [hint, setHint] = useState<Hint>(null);
  const [saving, setSaving] = useState(false);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!props.name.trim()) {
      setHint({ text: t("agent.general.nameRequired"), error: true });
      return;
    }
    setSaving(true);
    setHint(null);
    try {
      await props.onRename(props.name);
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section label={t("agent.common.name")}>
      <div className="space-y-2">
        <form onSubmit={(event) => void saveName(event)} className="flex gap-2">
          <input
            value={props.name}
            onChange={(event) => props.onNameChange(event.target.value)}
            maxLength={60}
            aria-label={t("agent.common.name")}
            className="min-w-0 flex-1 rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field"
          />
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? t("agent.common.saving") : t("agent.common.save")}
          </button>
        </form>
        <StatusText hint={hint} />
      </div>
    </Section>
  );
}
