import type { Agent } from "@/lib/api";
import { Avatar } from "../Avatar";
import { BotIcon as UnknownBot } from "../Icons";
import { iconBox } from "../ui";

/** Die Figur eines Bots. Ein gelöschter hat keine und bekommt ein schlichtes Feld. */
export function BotIcon({ agent, size }: { agent?: Agent; size: number }) {
  if (agent) return <Avatar agent={agent} size={size} />;
  return (
    <span className={`text-fg-muted ${iconBox}`}>
      <UnknownBot />
    </span>
  );
}
