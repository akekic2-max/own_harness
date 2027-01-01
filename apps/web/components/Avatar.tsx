"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { figureOf } from "@/lib/creature";
import { useIsWorking } from "@/lib/useActivity";
import { Creature } from "./Creature";

type Size = "xs" | "sm" | "md" | "list" | "lg" | "xl" | "2xl";

const SIZES: Record<Size, string> = {
  xs: "h-5 w-5",
  sm: "h-7 w-7",
  md: "h-9 w-9",
  list: "h-11 w-11",
  lg: "h-12 w-12",
  xl: "h-20 w-20",
  "2xl": "h-[96px] w-[96px]",
};

/** Was ein Bild braucht. So passt auch ein fremder Bot, von dem nicht mehr bekannt ist. */
type BotLook = Pick<Agent, "id" | "avatar_url" | "figure" | "template">;

/** Bild eines Bots: das hochgeladene Bild oder, ohne Bild, seine Figur. */
export function Avatar({ agent, size = "md" }: { agent: BotLook; size?: Size }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [agent.avatar_url]);
  const working = useIsWorking(agent.id);
  const image = agent.avatar_url && !failed ? agent.avatar_url : null;
  return (
    <span aria-hidden className={`${SIZES[size]} relative inline-block shrink-0`}>
      {image ? (
        <img
          src={fileUrl(image)}
          alt=""
          onError={() => setFailed(true)}
          className="h-full w-full rounded-full object-cover shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08)]"
        />
      ) : (
        <Creature
          figure={figureOf(agent)}
          color={agent.template.color}
          working={working}
          className="h-full w-full"
        />
      )}
      {working && <WorkingDots />}
    </span>
  );
}

/** Drei hüpfende Punkte am unteren Rand. Sie liegen über Figur und Bild und wachsen mit. */
function WorkingDots() {
  return (
    <svg viewBox="0 0 60 26" className="absolute -bottom-[14%] left-1/2 w-[62%] -translate-x-1/2">
      <rect x="1" y="1" width="58" height="24" rx="12" fill="#1d1d1f" stroke="white" strokeOpacity="0.22" />
      {[15, 30, 45].map((x, index) => (
        <circle
          key={x}
          className="creature-dot"
          style={{ animationDelay: `${index * 160}ms` }}
          cx={x}
          cy="13"
          r="5"
          fill="white"
        />
      ))}
    </svg>
  );
}

/** Overlapping avatars of a group's members, with a "+N" bubble when there are more than `max`. */
export function AvatarStack({
  agents,
  size = "xs",
  max = 4,
}: {
  agents: BotLook[];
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
        <span key={agent.id} className={index > 0 ? (size === "lg" ? "-ml-4" : "-ml-1") : ""}>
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

/** Zwei Figuren versetzt auf dem Platz von einer. So fluchten Gruppen in Listen mit einzelnen Bots. */
export function AvatarPair({ agents }: { agents: Agent[] }) {
  const [first, second] = agents;
  return (
    <span aria-hidden className="relative h-11 w-11 shrink-0">
      {first && (
        <span className="absolute top-0 left-0 flex">
          <Avatar agent={first} size="sm" />
        </span>
      )}
      {second && (
        <span className="absolute right-0 bottom-0 flex">
          <Avatar agent={second} size="sm" />
        </span>
      )}
    </span>
  );
}
