"use client";

import { useEffect, useState } from "react";
import { mentionHandle, type Agent, type Group } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { PANEL_MAX_WIDTH, PANEL_MIN_WIDTH, ResizeHandle } from "./AgentPanel";
import { Avatar } from "./Avatar";
import { BotCheckList } from "./GroupBots";
import { CloseIcon, PencilIcon } from "./Icons";
import { panelCloseButton } from "./ui";

type Props = {
  group: Group;
  agents: Agent[];
  width: number;
  onResize: (width: number) => void;
  onClose: () => void;
  onUpdateMembers: (agentIds: string[]) => Promise<unknown>;
  className?: string;
};

const primaryButton =
  "btn-primary";
const secondaryButton =
  "btn-secondary";

const clampWidth = (value: number) =>
  Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, value)));

/** Leiste rechts im Gruppenchat: zeigt die Bots und ändert, wer mitmacht. */
export function GroupMembersPanel({
  group,
  agents,
  width,
  onResize,
  onClose,
  onUpdateMembers,
  className = "",
}: Props) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>(group.members);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Beim Wechsel des Gruppenchats gilt eine angefangene Auswahl nicht mehr.
  useEffect(() => {
    setEditing(false);
    setSelected(group.members);
    setError(null);
  }, [group.id]);

  const members = group.members
    .map((id) => agents.find((agent) => agent.id === id))
    .filter((agent): agent is Agent => Boolean(agent));

  // Bei acht Bots ist Schluss, dieselbe Grenze gilt auf dem Server.
  function toggle(id: string) {
    setSelected((list) =>
      list.includes(id)
        ? list.filter((value) => value !== id)
        : list.length >= 8
          ? list
          : [...list, id],
    );
  }

  async function save() {
    if (selected.length < 2 || selected.length > 8) {
      setError(t("chat.members.countError"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onUpdateMembers([...selected]);
      setEditing(false);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const clamped = clampWidth(width);

  return (
    <aside
      aria-label={t("chat.members.title")}
      style={{ width: clamped, minWidth: PANEL_MIN_WIDTH }}
      className={`relative flex h-full flex-col border-l border-stroke bg-chrome shadow-dialog md:shadow-none ${className}`}
    >
      <ResizeHandle width={clamped} onResize={onResize} />
      <div className="flex min-h-0 flex-1 flex-col p-4 pt-(--round-button-top)">
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 pr-(--window-buttons)">
          <h2 title={t("chat.members.title")} className="min-w-0 truncate px-1 text-sm font-semibold">{t("chat.members.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("chat.members.close")}
            title={t("chat.members.close")}
            className={panelCloseButton}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-3">
          {editing ? (
            <div className="space-y-3">
              <BotCheckList
                agents={agents}
                selected={selected}
                onToggle={toggle}
                min={2}
                max={8}
              />
              <p className="px-2 text-xs text-fg-muted">{t("chat.members.rangeHint")}</p>
              {error && (
                <p role="alert" className="px-2 text-sm text-danger">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2 px-2 pt-1">
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving || selected.length < 2 || selected.length > 8}
                  className={primaryButton}
                >
                  {saving ? t("chat.saving") : t("chat.save")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setSelected(group.members);
                    setError(null);
                  }}
                  disabled={saving}
                  className={secondaryButton}
                >
                  {t("chat.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <>
              {members.length === 0 ? (
                <p className="px-2 text-sm text-fg-muted">{t("chat.members.empty")}</p>
              ) : (
                <ul className="space-y-1">
                  {members.map((agent) => (
                    <li key={agent.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                      <Avatar agent={agent} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{agent.name}</span>
                        <span className="block truncate text-xs text-fg-muted">
                          {mentionHandle(agent.name)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelected(group.members);
                  setError(null);
                  setEditing(true);
                }}
                className="btn-secondary mt-3 flex w-full items-center justify-center gap-1.5"
              >
                <PencilIcon className="h-3.5 w-3.5" />
                {t("chat.members.edit")}
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
