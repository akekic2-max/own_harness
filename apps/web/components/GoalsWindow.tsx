"use client";

import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { GoalsView } from "./goals/GoalsView";
import { OverlayWindow } from "./OverlayWindow";

/** Window around the goals of all bots, opened from the sidebar. */
export function GoalsWindow({
  agents,
  onClose,
  onWaitingCount,
}: {
  agents: Agent[];
  onClose: () => void;
  onWaitingCount: (count: number) => void;
}) {
  const { t } = useT();
  return (
    <OverlayWindow label={t("goals.window.title")} onClose={onClose}>
      <GoalsView agents={agents} title={t("goals.window.title")} onWaitingCount={onWaitingCount} />
    </OverlayWindow>
  );
}
