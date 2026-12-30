import { useEffect, useState } from "react";
import { api, type Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Section, StatusText, type Hint } from "./shared";

/** Was sich der Bot über seine Person gemerkt hat. Man kann es ändern oder leeren. */
export function MemoryTab({ agent }: { agent: Agent }) {
  const { t, language } = useT();
  const [memory, setMemory] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [hint, setHint] = useState<Hint>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .memory(agent.id)
      .then((data) => {
        if (!active) return;
        setMemory(data.content);
        setHint(null);
      })
      .catch((error: unknown) => {
        if (active) setHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agent.id, language]);

  async function saveMemory() {
    setSaving(true);
    setHint(null);
    try {
      await api.saveMemory(agent.id, memory);
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function clearMemory() {
    if (!window.confirm(t("agent.memory.clearConfirm", { owner: agent.owner }))) return;
    setClearing(true);
    setHint(null);
    try {
      await api.clearMemory(agent.id);
      const data = await api.memory(agent.id);
      setMemory(data.content);
      setHint({ text: t("agent.memory.cleared"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setClearing(false);
    }
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.memory.note")}</p>
        <textarea
          value={memory}
          onChange={(event) => setMemory(event.target.value)}
          rows={14}
          disabled={loading}
          aria-label={t("agent.memory.aria", { owner: agent.owner })}
          spellCheck={false}
          className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void saveMemory()}
            disabled={saving || loading || clearing}
            className="btn-primary"
          >
            {saving ? t("agent.common.saving") : t("agent.common.save")}
          </button>
          <button
            type="button"
            onClick={() => void clearMemory()}
            disabled={clearing || loading || saving}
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
