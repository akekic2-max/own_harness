"use client";

import { useEffect, useState } from "react";
import { API_URL, type Agent } from "@/lib/api";

type Size = "sm" | "md" | "lg" | "xl";

const SIZES: Record<Size, string> = {
  sm: "h-7 w-7 text-xs",
  md: "h-8 w-8 text-sm",
  lg: "h-12 w-12 text-lg",
  xl: "h-16 w-16 text-2xl",
};

export function Avatar({ agent, size = "md" }: { agent: Agent; size?: Size }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [agent.avatar_url]);
  const box = SIZES[size];
  if (agent.avatar_url && !failed) {
    return (
      <img
        src={`${API_URL}${agent.avatar_url}`}
        alt=""
        aria-hidden
        onError={() => setFailed(true)}
        className={`${box} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white`}
      style={{ backgroundColor: agent.template.color }}
    >
      {agent.name.charAt(0).toUpperCase()}
    </span>
  );
}
