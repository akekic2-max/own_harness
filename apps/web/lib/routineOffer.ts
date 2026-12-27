import type { Approval } from "./api";

/** The tool a bot offers daily work with; its card looks different from app approvals. */
export const ROUTINE_OFFER_TOOL = "routine_anbieten";

/** Read what the bot offers from its card. The server has already checked the details. */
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
