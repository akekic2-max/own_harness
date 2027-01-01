import { useState } from "react";
import { useT } from "@/lib/i18n";
import { EditButton } from "../knowledge/shared";
import { Markdown } from "../Markdown";
import { formField, formLabel } from "../ui";

/** Anweisungen zum Lesen. Der Rohtext erscheint erst, wenn man etwas ändern will. */
export function InstructionsDraft({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  // Die Hauptüberschrift ist der Name des Bots, und der steht schon ganz oben.
  const body = value.replace(/^\s*# .*\n+/, "");
  return (
    <section className="group relative">
      <h2 className={formLabel}>{t("agent.new.instructions")}</h2>
      {!editing && <EditButton name={t("agent.new.instructions")} onClick={() => setEditing(true)} />}
      {editing ? (
        <textarea
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={14}
          maxLength={50_000}
          aria-label={t("agent.new.instructions")}
          spellCheck={false}
          className={`block resize-y leading-normal ${formField}`}
        />
      ) : (
        // Lange Anweisungen scrollen in ihrem Feld, damit die Seite kurz bleibt.
        <div
          tabIndex={0}
          role="region"
          aria-label={t("agent.new.instructions")}
          className="max-h-60 min-h-37.5 overflow-y-auto rounded-2xl bg-field px-4 py-3"
        >
          <Markdown text={body} />
        </div>
      )}
    </section>
  );
}
