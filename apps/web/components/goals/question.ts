/** Eine Zeile, die mit „-“, „*“, „•“ oder einer Nummer beginnt. */
const BULLET_LINE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
// "(1) …, (2) …" inside one sentence, as bots write it when they ask for several decisions.
const NUMBERED_ITEM = /\s*\((\d+)\)\s*/;

export type Question = { intro: string; items: string[]; outro: string };

/** Split the bot's request into its single decisions; returns no items for plain prose. */
export function parseQuestion(text: string): Question {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const bullets = lines.map((line) => BULLET_LINE.exec(line)?.[1] ?? null);
  if (bullets.some((item) => item !== null)) {
    const first = bullets.findIndex((item) => item !== null);
    const last = bullets.findLastIndex((item) => item !== null);
    return {
      intro: lines.slice(0, first).join(" "),
      items: bullets.slice(first, last + 1).filter((item): item is string => item !== null),
      outro: lines.slice(last + 1).join(" "),
    };
  }
  // split() with one capture group yields [intro, "1", item, "2", item, ...].
  const parts = text.split(NUMBERED_ITEM);
  const items: string[] = [];
  for (let index = 2; index < parts.length; index += 2) {
    const item = parts[index].replace(/[,;]\s*$/, "").trim();
    if (item) items.push(item);
  }
  if (items.length < 2) return { intro: text, items: [], outro: "" };
  // A closing sentence after the last point belongs below the list, not into the point.
  const tail = /^(.*?[.!?])\s+(\p{Lu}.*)$/su.exec(items[items.length - 1]);
  if (tail) items[items.length - 1] = tail[1].replace(/\.$/, "");
  return { intro: parts[0].trim(), items, outro: tail ? tail[2] : "" };
}

/** The question in one line for the overview, without list markers. */
export function questionLine(text: string): string {
  const { intro, items, outro } = parseQuestion(text);
  return [intro, ...items, outro].filter(Boolean).join(" · ");
}
