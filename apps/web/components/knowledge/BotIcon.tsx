import type { Agent } from "@/lib/api";
import { Avatar } from "../Avatar";
import { UnknownBotIcon } from "./icons";

/** The figure of a bot. A deleted or unknown bot has none and gets a plain tile of the same size. */
export function BotIcon({ agent }: { agent?: Agent }) {
  if (agent) return <Avatar agent={agent} size="md" />;
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hover text-fg-subtle">
      <UnknownBotIcon className="h-5 w-5" />
    </span>
  );
}
