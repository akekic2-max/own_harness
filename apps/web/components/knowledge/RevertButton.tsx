"use client";

import { api, type KnowledgeChange } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useSubmit } from "../useSubmit";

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
  const { saving, hint, submit } = useSubmit();
  function revert() {
    if (!window.confirm(t("knowledge.curator.revertConfirm", { path: title }))) return;
    void submit(async () => {
      await api.revertChange(change.id);
      onChanged();
    });
  }
  return (
    <>
      <button type="button" onClick={revert} disabled={saving} className="btn-secondary">
        {t(saving ? "knowledge.curator.reverting" : "knowledge.curator.revert")}
      </button>
      {hint && (
        <p role="alert" className="text-sm text-danger">
          {hint.text}
        </p>
      )}
    </>
  );
}
