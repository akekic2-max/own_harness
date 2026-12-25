"use client";

import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { GoalsView } from "./goals/GoalsView";
import { OverlayWindow } from "./OverlayWindow";

/** Window around the goals of all bots, opened from the sidebar. */
export function GoalsWindow({
  agents,
  onClose,
  onWaiting,
}: {
  agents: Agent[];
  onClose: () => void;
  onWaiting: (agentIds: string[]) => void;
}) {
  const { t } = useT();
  return (
    <OverlayWindow label={t("goals.window.title")} onClose={onClose}>
      <GoalsView agents={agents} title={t("goals.window.title")} onWaiting={onWaiting} />
    </OverlayWindow>
  );
}
