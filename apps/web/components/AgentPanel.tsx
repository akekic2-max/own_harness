"use client";

import type { Agent } from "@/lib/api";
import { Avatar } from "./Avatar";
import { CloseIcon } from "./Icons";

type Props = {
  agent: Agent;
  onClose: () => void;
};

export function AgentPanel({ agent, onClose }: Props) {
  return (
    <aside className="relative hidden h-full w-(--panel-width) shrink-0 flex-col bg-chrome p-4 md:flex">
      <button
        onClick={onClose}
        aria-label="Schließen"
        className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover"
      >
        <CloseIcon />
      </button>
      <div className="flex flex-col items-center gap-1 pt-8 text-center">
        <Avatar agent={agent} size="lg" />
        <h2 className="mt-2 text-lg font-semibold">{agent.name}</h2>
        <p className="text-sm text-fg-muted">{agent.template.label}</p>
      </div>
    </aside>
  );
}
