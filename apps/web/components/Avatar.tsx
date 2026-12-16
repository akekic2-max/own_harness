import type { Agent } from "@/lib/api";

export function Avatar({ agent, size = "md" }: { agent: Agent; size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-12 w-12 text-lg" : "h-8 w-8 text-sm";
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
