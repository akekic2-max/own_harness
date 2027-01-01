import { useState } from "react";
import { useT } from "@/lib/i18n";
import { SectionHead } from "../knowledge/ListSection";
import { EditButton } from "../knowledge/shared";
import { Markdown } from "../Markdown";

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
    <section>
      <SectionHead
        title={t("agent.new.instructions")}
        hint={t("agent.new.instructionsHint")}
        action={
          !editing && (
            <EditButton name={t("agent.new.instructions")} onClick={() => setEditing(true)} />
          )
        }
      />
      <div className="mt-3">
        {editing ? (
          <textarea
            autoFocus
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={18}
            maxLength={50_000}
            aria-label={t("agent.new.instructions")}
            spellCheck={false}
            className="block w-full resize-y rounded-xl border border-transparent bg-field px-4 py-3 font-mono text-sm leading-relaxed focus-field"
          />
        ) : (
          <div className="rounded-3xl bg-card px-5 py-6 sm:px-7">
            <Markdown text={body} />
          </div>
        )}
      </div>
    </section>
  );
}
