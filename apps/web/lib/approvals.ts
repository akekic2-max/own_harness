import type { Approval, ApprovalDecision } from "./api";

/** The card as it looks after a decision, shown before the server confirms it. */
export function decidedApproval<T extends Approval>(approval: T, answer: ApprovalDecision): T {
  const decided = { ...approval, status: answer.decision };
  if (answer.decision === "responded") return { ...decided, message: answer.message };
  if (answer.decision !== "edited") return decided;
  return {
    ...decided,
    args: approval.args.map((arg) => ({ ...arg, value: answer.args[arg.name] ?? arg.value })),
  };
}

/** Whether an edited text still fits its field; the server checks the same. */
export function isValidEdit(arg: Approval["args"][number], text: string): boolean {
  // Ein leeres Feld („null“) sagt nichts über seine Art, deshalb ist dort auch Text erlaubt.
  if (!arg.json || arg.value === "null") return true;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
