import type { Approval } from "./api";

/** Mit diesem Tool bietet ein Bot Tägliches an. Die Karte sieht anders aus als bei Apps. */
export const ROUTINE_OFFER_TOOL = "routine_anbieten";

/** Liest das Angebot aus der Karte. Der Server hat die Angaben schon geprüft. */
export function offeredRoutine(approval: Approval) {
  const value = (name: string) => approval.args.find((arg) => arg.name === name)?.value ?? "";
  const times = JSON.parse(value("uhrzeiten") || "[]") as string[];
  return {
    name: value("name"),
    description: value("beschreibung"),
    task: value("auftrag"),
    times: [...new Set(times)].sort(),
  };
}
