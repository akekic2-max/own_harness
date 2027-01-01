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

// Länger oder mehrzeilig ist eine Angabe kein Eckpunkt mehr, sondern der Inhalt selbst.
const FACT_MAX_LENGTH = 120;
const HTML_TAG = /<(html|body|table|div|p|h[1-6]|br|img|span|section)\b[^>]*>/i;

/** Trennt kurze Angaben wie Empfänger und Betreff vom eigentlichen Inhalt. */
export function splitArgs(args: Approval["args"]): { facts: Approval["args"]; contents: Approval["args"] } {
  const isContent = ({ value }: Approval["args"][number]) =>
    value.length > FACT_MAX_LENGTH || value.includes("\n") || HTML_TAG.test(value);
  return { facts: args.filter((arg) => !isContent(arg)), contents: args.filter(isContent) };
}

/** Ob sich eine Angabe als gestaltete Seite zeigen lässt, etwa ein Newsletter. */
export const isHtml = (arg: Approval["args"][number]) => !arg.json && HTML_TAG.test(arg.value);

/**
 * Seite für den abgeschotteten Rahmen der Vorschau. Sie darf nichts aus dem Internet laden: Sonst erführe ein
 * Fremder schon beim Ansehen davon, oder der Inhalt ginge hinaus, bevor jemand zugestimmt hat. Links öffnen
 * nichts, weil der Rahmen keine neuen Fenster aufmachen darf.
 */
export const previewPage = (html: string) =>
  `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"><base target="_blank">${html}`;

/** Was der Bot tun will, mit der App davor. */
export const actionTitle = ({ app, action }: Approval) => (app ? `${app}: ${action}` : action);
