import type { Agent } from "@/lib/api";
import { figureOf } from "@/lib/creature";
import { Creature } from "./Creature";

/** ENTWURF. Leere Stelle: Die Figur des Bots und ein Satz, was hier später erscheint. */
export function EmptyHint({ agent, title, text }: { agent?: Agent; title: string; text: string }) {
  return (
    <div className="flex animate-rise flex-col items-center rounded-2xl border border-dashed border-stroke-strong px-6 py-8 text-center">
      {agent && (
        <Creature
          figure={{ ...figureOf(agent), face: "relaxed" }}
          color={agent.template.color}
          className="h-16 w-16"
        />
      )}
      <p className="mt-3 text-sm font-semibold">{title}</p>
      <p className="mt-1 max-w-80 text-sm text-balance text-fg-muted">{text}</p>
    </div>
  );
}
