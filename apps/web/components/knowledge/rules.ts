/** The rules file is Markdown. Usually it is a heading and one line per rule. */

const DEFAULT_HEADING = "# Unternehmensregeln";

/** Splits off the heading, since the page has its own. */
function split(content: string): { heading: string; body: string } {
  const match = /^\s*(# .*)(?:\n|$)/.exec(content);
  return match
    ? { heading: match[1].trim(), body: content.slice(match[0].length).trim() }
    : { heading: DEFAULT_HEADING, body: content.trim() };
}

/** The text without its heading. */
export const rulesBody = (content: string) => split(content).body;

/** One entry per rule, or null if the text is more than a plain list and must be shown as it is. */
export const parseRules = (content: string) => parseList(rulesBody(content));

/** The items of a plain list, or null for any other text. */
export function parseList(text: string): string[] | null {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.every((line) => /^[-*] /.test(line)) ? lines.map((line) => line.slice(2).trim()) : null;
}

/** The file with a new text. The heading stays. */
export const withBody = (content: string, body: string) =>
  `${split(content).heading}\n${body.trim() ? `\n${body.trim()}\n` : ""}`;

/** Rules as Markdown lines, without blank ones. */
export const rulesToBody = (rules: string[]) =>
  rules
    .filter((rule) => rule.trim())
    .map((rule) => `- ${rule.trim()}`)
    .join("\n");
