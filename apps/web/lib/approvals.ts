import type { Approval, ApprovalDecision } from "./api";
import { oneLine } from "./conversations";
import { ROUTINE_OFFER_TOOL } from "./routineOffer";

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

// Was in der Vorschau nichts laden darf und was dabei aus der Seite fliegt: Diese Teile könnten schon beim
// Ansehen eine Verbindung aufbauen oder die Regeln umgehen.
const PREVIEW_RULES = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"><meta http-equiv="x-dns-prefetch-control" content="off">`;
const PREVIEW_REMOVED = "base, link, meta, template, iframe, frame, object, embed, script";

/**
 * Seite für den abgeschotteten Rahmen der Vorschau. Sie darf nichts aus dem Internet laden: Sonst erführe ein
 * Fremder schon beim Ansehen davon, oder der Inhalt ginge hinaus, bevor jemand zugestimmt hat. Links wollen ein
 * neues Fenster öffnen, und das verbietet der Rahmen.
 */
export function previewPage(html: string): string {
  const page = new DOMParser().parseFromString(html, "text/html");
  page.querySelectorAll(PREVIEW_REMOVED).forEach((element) => element.remove());
  page.querySelectorAll("a, area").forEach((link) => link.setAttribute("target", "_blank"));
  page.head.insertAdjacentHTML("afterbegin", PREVIEW_RULES);
  return `<!doctype html>${page.documentElement.outerHTML}`;
}

const REMOTE_IMAGE = /(<img\b[^>]*\bsrc\s*=\s*["']?\s*|url\(\s*["']?\s*)(https?:)?\/\//i;

/** Ob in einer Seite Bilder aus dem Internet fehlen, weil die Vorschau sie nicht lädt. */
export const hasRemoteImages = (html: string) => REMOTE_IMAGE.test(html);

// Bei diesen Feldern eines Eintrags sieht man auch ohne Namen, was es ist. Bei allen anderen steht er dabei.
const PLAIN_FIELD = /^(titel|title|name|text|beschreibung|description)$/i;
const entryLine = ([name, value]: [string, string]) => (PLAIN_FIELD.test(name) ? value : `${name}: ${value}`);

/**
 * Liest eine Liste gleichartiger Einträge, etwa acht Texte mit Titel. Jeder Eintrag wird zu seinen Zeilen. Alles
 * andere ergibt „null“ und steht als Text da, damit in der Vorschau nichts fehlt.
 */
export function listEntries({ value, json }: Approval["args"][number]): string[][] | null {
  if (!json) return null;
  try {
    const list: unknown = JSON.parse(value);
    if (!Array.isArray(list) || list.length === 0) return null;
    if (list.some(Array.isArray)) return null;
    // Ein bloßer Text zählt als Eintrag mit nur diesem einen Feld.
    const entries = list.map((entry) => Object.entries(typeof entry === "string" ? { text: entry } : (entry ?? {})));
    const readable = entries.every((entry) => entry.length > 0 && entry.every(([, part]) => typeof part === "string"));
    return readable ? (entries as [string, string][][]).map((entry) => entry.map(entryLine)) : null;
  } catch {
    return null;
  }
}

/** Die Aktion als Frage, etwa „Newsletter senden?“. */
export const actionQuestion = ({ action }: Approval) => `${action.replace(/[.?!\s]+$/, "")}?`;

/** Was links in der Liste steht: die letzte Frage des Bots in seinen Worten, sonst die Aktion als Frage. */
export const waitingLine = (approval: Approval & { note: string }) =>
  oneLine(approval.note).match(/[^.!?:]+\?(?=[^?]*$)/)?.[0].trim() ?? actionQuestion(approval);

// Ein Wert aus mehreren Wörtern spricht für sich. Nur bei Empfängern steht immer dabei, dass es welche sind.
const RECIPIENT = /^(an|to|cc|bcc)$/i;
function factText({ name, value }: Approval["args"][number]): string {
  const clear = /\s/.test(value.trim()) && !RECIPIENT.test(name);
  return clear ? value : `${name} ${value}`;
}

/** Die kurzen Angaben in einer Zeile, etwa „An 1.240 Leute, Der Frühling ist geröstet“. */
export const factLine = ({ args }: Approval) =>
  splitArgs(args)
    .facts.filter(({ value }) => value)
    .map(factText)
    .join(", ");

/** Was der Bot tun will, mit der App davor. */
export const actionTitle = ({ app, action }: Approval) => (app ? `${app}: ${action}` : action);

/** Ob rechts eine Vorschau passt. Ein Vorschlag für eine tägliche Aufgabe hat eine eigene Karte. */
export const hasPreview = ({ status, tool }: Approval) =>
  status === "pending" && tool !== ROUTINE_OFFER_TOOL;
