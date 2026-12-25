"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/lib/api";
import { fileUrl } from "@/lib/connection";

type Size = "xs" | "sm" | "md" | "lg" | "xl";

const SIZES: Record<Size, string> = {
  xs: "h-5 w-5 text-2xs",
  sm: "h-7 w-7 text-xs",
  md: "h-8 w-8 text-sm",
  lg: "h-12 w-12 text-lg",
  xl: "h-16 w-16 text-2xl tracking-normal",
};

export function Avatar({ agent, size = "md" }: { agent: Agent; size?: Size }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [agent.avatar_url]);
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
  return (
    <span
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)]`}
      style={{
        backgroundColor: agent.template.color,
        backgroundImage: "linear-gradient(140deg, rgb(255 255 255 / 0.24), rgb(255 255 255 / 0) 55%, rgb(0 0 0 / 0.14))",
      }}
    >
      {agent.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Overlapping avatars of a group's members, with a "+N" bubble when there are more than `max`. */
export function AvatarStack({
  agents,
  size = "xs",
  max = 4,
  ringClassName = "ring-chrome",
}: {
  agents: Agent[];
  size?: Size;
  max?: number;
  ringClassName?: string;
}) {
  if (agents.length === 0) return null;
  const shown = agents.slice(0, max);
  const extra = agents.length - shown.length;
  const bubble =
    size === "xs"
      ? "h-5 w-5 text-2xs"
      : size === "sm"
        ? "h-7 w-7 text-2xs"
        : "h-8 w-8 text-xs";
  return (
    <span className="flex shrink-0 items-center">
      {shown.map((agent, index) => (
        <span
          key={agent.id}
          className={`${index > 0 ? "-ml-1.5" : ""} rounded-full ring-2 ${ringClassName}`}
        >
          <Avatar agent={agent} size={size} />
        </span>
      ))}
      {extra > 0 && (
        <span
          className={`${bubble} -ml-1.5 inline-flex items-center justify-center rounded-full bg-active font-medium text-fg-muted ring-2 ${ringClassName}`}
        >
          +{extra}
        </span>
      )}
    </span>
  );
}
