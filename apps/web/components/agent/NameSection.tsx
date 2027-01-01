import { useT } from "@/lib/i18n";
import { Section, StatusText } from "./shared";
import { useSubmit } from "./useSubmit";

type Props = {
  name: string;
  onNameChange: (name: string) => void;
  onRename: (name: string) => Promise<unknown>;
};

/** Name des Bots. Den Text hält das Fenster, damit er schon beim Tippen oben erscheint. */
export function NameSection(props: Props) {
  const { t } = useT();
  const { saving, hint, setHint, submit } = useSubmit();

  function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!props.name.trim()) {
      setHint({ text: t("agent.general.nameRequired"), error: true });
      return;
    }
    void submit(() => props.onRename(props.name), t("agent.common.saved"));
  }

  return (
    <Section label={t("agent.common.name")}>
      <div className="space-y-2">
        <form onSubmit={saveName} className="flex gap-2">
          <input
            value={props.name}
            onChange={(event) => props.onNameChange(event.target.value)}
            maxLength={60}
            aria-label={t("agent.common.name")}
            className="min-w-0 flex-1 rounded-lg border border-transparent bg-field px-3 py-1.5 text-sm focus-field"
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
