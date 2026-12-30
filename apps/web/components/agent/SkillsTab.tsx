import { useEffect, useState } from "react";
import { api, type Agent, type Skill } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ChevronIcon } from "../Icons";
import { Markdown } from "../Markdown";
import { Section } from "./shared";

/** Lists the agent's Deep Agents skills (`skills/<name>/SKILL.md`), expandable to the full text. */
export function SkillsTab({ agent }: { agent: Agent }) {
  const agentId = agent.id;
  const { t, language } = useT();
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSkills(null);
    setError(null);
    api
      .skills(agentId)
      .then((list) => active && setSkills(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId, language]);

  async function remove(skill: Skill) {
    if (!window.confirm(t("agent.skills.deleteConfirm", { name: skill.title }))) return;
    setError(null);
    try {
      await api.deleteSkill(agentId, skill.name);
      setSkills((list) => list?.filter((item) => item.name !== skill.name) ?? null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.skills.note")}</p>
        {error && <p className="text-sm text-danger">{error}</p>}
        {!skills && !error && <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>}
        {skills?.length === 0 && (
          <p className="text-sm text-fg-muted">{t("agent.skills.empty")}</p>
        )}
        {skills && skills.length > 0 && (
          <ul className="divide-y divide-stroke overflow-hidden rounded-xl border border-stroke">
            {skills.map((skill) => {
              const expanded = open === skill.name;
              return (
                <li key={skill.name}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : skill.name)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {skill.title}
                        {skill.own && (
                          <span className="rounded-full bg-hover px-2 py-0.5 text-2xs text-fg-muted">
                            {t("agent.skills.own")}
                          </span>
                        )}
                      </span>
                      <span className="block text-[0.8125rem] font-medium text-fg-muted">{skill.description}</span>
                    </span>
                    <ChevronIcon
                      className={`mt-1 h-4 w-4 shrink-0 text-fg-muted transition-transform ${
                        expanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {expanded && (
                    <div className="border-t border-stroke bg-pane px-4 py-3 text-sm">
                      <Markdown text={skill.content.replace(/^---[\s\S]*?---\s*/, "")} />
                      {skill.own && agent.owned && (
                        <button
                          type="button"
                          onClick={() => void remove(skill)}
                          className="btn-danger mt-3"
                        >
                          {t("agent.common.delete")}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}
