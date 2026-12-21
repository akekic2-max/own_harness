"use client";

import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "./Avatar";

type Props = {
  agents: Agent[];
  selected: string[];
  onToggle: (id: string) => void;
  min?: number;
  max?: number;
};

/** Checkbox list of bots with avatar and tagline; keeps `min` bots selected and blocks more than `max`. */
export function BotCheckList({ agents, selected, onToggle, min = 0, max = 8 }: Props) {
  const { t } = useT();
  if (agents.length === 0) {
    return <p className="px-2 py-3 text-sm text-fg-muted">{t("chat.bots.empty")}</p>;
  }
  return (
    <ul className="space-y-0.5">
      {agents.map((agent) => {
        const checked = selected.includes(agent.id);
        const blocked = checked ? selected.length <= min : selected.length >= max;
        return (
          <li key={agent.id}>
            <label
              className={`flex items-center gap-3 rounded-xl px-2 py-2 ${
                blocked ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-hover"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={blocked}
                onChange={() => onToggle(agent.id)}
                className="h-4 w-4 shrink-0"
                style={{ accentColor: "var(--accent)" }}
              />
              <Avatar agent={agent} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{agent.name}</span>
                <span className="block truncate text-xs text-fg-muted">
                  {agent.template.tagline}
                </span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
