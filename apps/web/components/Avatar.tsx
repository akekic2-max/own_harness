"use client";

import { useEffect, useState } from "react";
import type { Agent } from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { figureOf } from "@/lib/creature";
import { useIsWorking } from "@/lib/useActivity";
import { Creature } from "./Creature";

/** Kantenlänge in Pixeln bei normaler Schriftgröße. Mit großer Schrift wachsen die Figuren mit. */
const square = (size: number) => ({ width: `${size / 16}rem`, height: `${size / 16}rem` });

/** Was ein Bild braucht. So passt auch ein fremder Bot, von dem nicht mehr bekannt ist. */
type BotLook = Pick<Agent, "id" | "avatar_url" | "figure" | "template">;

/** Bild eines Bots: das hochgeladene Bild oder, ohne Bild, seine Figur. */
export function Avatar({ agent, size = 36 }: { agent: BotLook; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [agent.avatar_url]);
  const working = useIsWorking(agent.id);
  const image = agent.avatar_url && !failed ? agent.avatar_url : null;
  return (
    <span aria-hidden style={square(size)} className="relative inline-block shrink-0">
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
      {/* Eine Figur blickt bei der Arbeit nachdenklich. Ein hochgeladenes Bild kann das nicht, darum die Punkte. */}
      {working && image && <WorkingDots />}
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
  size = 20,
  max = 4,
}: {
  agents: BotLook[];
  size?: number;
  max?: number;
}) {
  if (agents.length === 0) return null;
  const shown = agents.slice(0, max);
  const extra = agents.length - shown.length;
  return (
    <span className="flex shrink-0 items-center">
      {shown.map((agent, index) => (
        <span key={agent.id} className={`flex ${index > 0 ? (size > 40 ? "-ml-4" : "-ml-1") : ""}`}>
          <Avatar agent={agent} size={size} />
        </span>
      ))}
      {extra > 0 && (
        <span
          style={square(Math.min(size, 36))}
          className="ml-0.5 inline-flex items-center justify-center rounded-full bg-active text-xs font-medium text-fg-muted"
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

/** Zwei Figuren versetzt auf dem Platz von einer. So fluchten Gruppen in Listen mit einzelnen Bots. */
export function AvatarPair({ agents, size = 44 }: { agents: Agent[]; size?: number }) {
  const part = (size * 29) / 44;
  const [first, second] = agents;
  return (
    <span aria-hidden style={square(size)} className="relative shrink-0">
      {first && (
        <span className="absolute top-0 left-0 flex">
          <Avatar agent={first} size={part} />
        </span>
      )}
      {second && (
        <span className="absolute right-0 bottom-0 flex">
          <Avatar agent={second} size={part} />
        </span>
      )}
    </span>
  );
}
