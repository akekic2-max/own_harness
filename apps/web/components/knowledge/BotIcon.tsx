import type { Agent } from "@/lib/api";
import { Avatar } from "../Avatar";
import { BotIcon as UnknownBot } from "../Icons";
import { iconBox } from "../ui";

/** The figure of a bot. A deleted or unknown bot has none and gets a plain tile instead. */
export function BotIcon({ agent, size }: { agent?: Agent; size: number }) {
  if (agent) return <Avatar agent={agent} size={size} />;
  return (
    <span className={`text-fg-muted ${iconBox}`}>
      <UnknownBot />
    </span>
  );
}
