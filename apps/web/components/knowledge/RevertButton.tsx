"use client";

import { api, type KnowledgeChange } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useSave } from "./useSave";

/** Nimmt eine Änderung zurück. Vorher wird gefragt, denn das Gelernte gilt für alle Bots. */
export function RevertButton({
  change,
  title,
  onChanged,
}: {
  change: KnowledgeChange;
  title: string;
  onChanged: () => void;
}) {
  const { t } = useT();
  const { saving, error, run } = useSave();
  function revert() {
    if (!window.confirm(t("knowledge.curator.revertConfirm", { path: title }))) return;
    void run(async () => {
      await api.revertChange(change.id);
      onChanged();
    });
  }
  return (
    <>
      <button type="button" onClick={revert} disabled={saving} className="btn-secondary">
        {t(saving ? "knowledge.curator.reverting" : "knowledge.curator.revert")}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </>
  );
}
