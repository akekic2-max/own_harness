/** Format a pure goal date (YYYY-MM-DD) in the UI language without a time zone shift. */
export function formatGoalDay(value: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return "–";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(date);
}

const timestampFormats = new Map<string, Intl.DateTimeFormat>();

/** Format an ISO timestamp in Europe/Berlin as medium date and short time. */
export function formatGoalTimestamp(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  let format = timestampFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      timeZone: "Europe/Berlin",
      dateStyle: "medium",
      timeStyle: "short",
    });
    timestampFormats.set(locale, format);
  }
  return format.format(date);
}
