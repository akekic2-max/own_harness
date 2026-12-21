"use client";

import type { Agent } from "@/lib/api";
import { Avatar } from "../Avatar";

const FALLBACK_SIZES = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-7 w-7 text-xs",
  md: "h-8 w-8 text-sm",
  lg: "h-12 w-12 text-lg",
} as const;

/** Avatar of the bot that owns a goal, falling back to an initial when the agent is unknown. */
export function GoalAgentAvatar({
  agent,
  name,
  size = "sm",
}: {
  agent?: Agent;
  name: string;
  size?: keyof typeof FALLBACK_SIZES;
}) {
  if (agent) return <Avatar agent={agent} size={size} />;
  return (
    <span
      aria-hidden
      className={`${FALLBACK_SIZES[size]} inline-flex shrink-0 items-center justify-center rounded-full bg-active font-semibold text-fg-muted`}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
