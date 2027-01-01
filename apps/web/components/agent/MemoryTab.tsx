import { useEffect, useState } from "react";
import { api, type Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { Section } from "./shared";
import { StatusText } from "../StatusText";
import { useSubmit } from "../useSubmit";

/** Was sich der Bot über seine Person gemerkt hat. Man kann es ändern oder leeren. */
export function MemoryTab({ agent }: { agent: Agent }) {
  const { t, language } = useT();
  // Den eigenen Namen kann man gerade erst geändert haben, die Liste der Bots kennt dann noch den alten.
  const me = useMe();
  const owner = agent.owned ? me.name : agent.owner;
  // Leer, bis geladen ist. Scheitert das Laden, bleibt das Feld gesperrt, sonst würde Speichern den
  // echten Text mit einem leeren überschreiben.
  const [memory, setMemory] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const { saving, hint, setHint, submit } = useSubmit();

  useEffect(() => {
    let active = true;
    api
      .memory(agent.id)
      .then((data) => {
        if (!active) return;
        setMemory(data.content);
        setHint(null);
      })
      .catch((error: unknown) => {
        if (active) setHint({ text: (error as Error).message, error: true });
      });
    return () => {
      active = false;
    };
  }, [agent.id, language]);

  function saveMemory() {
    if (memory === null) return;
    void submit(() => api.saveMemory(agent.id, memory), t("agent.common.saved"));
  }

  async function clearMemory() {
    if (!window.confirm(t("agent.memory.clearConfirm", { owner }))) return;
    setClearing(true);
    await submit(async () => {
      await api.clearMemory(agent.id);
      setMemory((await api.memory(agent.id)).content);
    }, t("agent.memory.cleared"));
    setClearing(false);
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.memory.note")}</p>
        <textarea
          value={memory ?? ""}
          onChange={(event) => setMemory(event.target.value)}
          rows={14}
          disabled={memory === null}
          aria-label={t("agent.memory.aria", { owner })}
          spellCheck={false}
          className="min-h-[40vh] w-full resize-y rounded-xl border border-transparent bg-field p-3 font-mono text-sm leading-relaxed focus-field"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={saveMemory}
            disabled={saving || memory === null}
            className="btn-primary"
          >
            {saving && !clearing ? t("agent.common.saving") : t("agent.common.save")}
          </button>
          <button
            type="button"
            onClick={() => void clearMemory()}
            disabled={saving || memory === null}
            className="btn-secondary"
          >
            {clearing ? t("agent.memory.clearing") : t("agent.memory.clear")}
          </button>
          <StatusText hint={hint} />
        </div>
      </div>
    </Section>
  );
}
