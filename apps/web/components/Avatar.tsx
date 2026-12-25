"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { useIsWorking } from "@/lib/useActivity";
import { Creature } from "./Creature";

type Size = "xs" | "sm" | "md" | "lg" | "xl";

const SIZES: Record<Size, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-9 w-9",
  lg: "h-12 w-12",
  xl: "h-20 w-20",
};

/** Bild eines Bots: das hochgeladene Bild oder, ohne Bild, seine Figur. */
export function Avatar({ agent, size = "md" }: { agent: Agent; size?: Size }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [agent.avatar_url]);
  const working = useIsWorking(agent.id);
  const box = SIZES[size];
  if (agent.avatar_url && !failed) {
    return (
      <img
        src={fileUrl(agent.avatar_url)}
        alt=""
        aria-hidden
        onError={() => setFailed(true)}
        className={`${box} shrink-0 rounded-full object-cover shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]`}
      />
    );
  }
  return <Creature agentId={agent.id} color={agent.template.color} working={working} className={box} />;
}

/** Overlapping avatars of a group's members, with a "+N" bubble when there are more than `max`. */
export function AvatarStack({
  agents,
  size = "xs",
  max = 4,
}: {
  agents: Agent[];
  size?: Size;
  max?: number;
}) {
  if (agents.length === 0) return null;
  const shown = agents.slice(0, max);
  const extra = agents.length - shown.length;
  const bubble =
    size === "xs"
      ? "h-5 w-5 text-2xs"
      : size === "sm"
        ? "h-7 w-7 text-2xs"
        : "h-9 w-9 text-xs";
  return (
    <span className="flex shrink-0 items-center">
      {shown.map((agent, index) => (
        <span key={agent.id} className={index > 0 ? "-ml-1" : ""}>
          <Avatar agent={agent} size={size} />
        </span>
      ))}
      {extra > 0 && (
        <span
          className={`${bubble} ml-0.5 inline-flex items-center justify-center rounded-full bg-active font-medium text-fg-muted`}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
