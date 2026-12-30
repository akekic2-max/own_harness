import { useState } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Section, StatusText, type Hint } from "./shared";

type Props = { agent: Agent; onDelete: () => Promise<unknown>; onClose: () => void };

/** Löscht einen eigenen Bot, nach einer Rückfrage. */
export function DeleteSection(props: Props) {
  const { t } = useT();
  const { agent, onClose } = props;
  const [deleting, setDeleting] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  async function removeAgent() {
    if (!window.confirm(t("agent.general.deleteConfirm", { name: agent.name }))) return;
    setDeleting(true);
    setHint(null);
    try {
      await props.onDelete();
      onClose();
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
      setDeleting(false);
    }
  }

  return (
    <Section label={t("agent.general.deleteBot")}>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.general.deleteNote")}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void removeAgent()}
            disabled={deleting}
            className="btn-danger"
          >
            {deleting ? t("agent.common.deleting") : t("agent.general.deleteBot")}
          </button>
          <StatusText hint={hint} />
        </div>
      </div>
    </Section>
  );
}
