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

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Format an ISO timestamp in Europe/Berlin as a medium date without time. */
export function formatGoalDate(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  let format = dateFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { timeZone: "Europe/Berlin", dateStyle: "medium" });
    dateFormats.set(locale, format);
  }
  return format.format(date);
}

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

function relativeFormat(locale: string): Intl.RelativeTimeFormat {
  let format = relativeFormats.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
    relativeFormats.set(locale, format);
  }
  return format;
}

/**
 * Relative time for an ISO timestamp: "vor 3 Std.", "gestern" / "yesterday",
 * or a plain date once the timestamp is older (or newer) than a week.
 */
export function formatGoalRelative(value: string, locale: string, now: number = Date.now()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const diff = date.getTime() - now;
  const abs = Math.abs(diff);
  const format = relativeFormat(locale);
  if (abs < 60_000) return format.format(0, "second");
  if (abs < 3_600_000) return format.format(Math.trunc(diff / 60_000), "minute");
  if (abs < 86_400_000) return format.format(Math.trunc(diff / 3_600_000), "hour");
  if (abs < 7 * 86_400_000) return format.format(Math.trunc(diff / 86_400_000), "day");
  return formatGoalDate(value, locale);
}
