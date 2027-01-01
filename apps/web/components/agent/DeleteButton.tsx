import { useState } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { StatusText, type Hint } from "../StatusText";

type Props = { agent: Agent; onDelete: () => Promise<unknown>; onClose: () => void };

/** Löscht den Bot. Die Rückfrage davor sagt, was alles mit ihm verschwindet. */
export function DeleteButton({ agent, onDelete, onClose }: Props) {
  const { t } = useT();
  const [deleting, setDeleting] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  async function remove() {
    if (!window.confirm(t("agent.general.deleteConfirm", { name: agent.name }))) return;
    setDeleting(true);
    setHint(null);
    try {
      await onDelete();
      onClose();
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
      setDeleting(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => void remove()}
        disabled={deleting}
        className="btn-secondary btn-large text-danger!"
      >
        {t(deleting ? "agent.common.deleting" : "agent.general.deleteBot")}
      </button>
      <StatusText hint={hint} />
    </div>
  );
}
