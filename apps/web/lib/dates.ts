/** Formate zu bauen ist langsam. Deshalb wird jedes nur einmal je Sprache gebaut. */
const timestampFormats = new Map<string, Intl.DateTimeFormat>();

/** Datum und Uhrzeit in deutscher Zeit. */
export function formatTimestamp(value: string, locale: string): string {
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

/** Nur das Datum, in deutscher Zeit. */
export function formatDay(value: string, locale: string): string {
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
 * Wie lange etwas her ist, etwa „vor 3 Std.“ oder „gestern“. Ab einer Woche steht dort das Datum.
 */
export function formatRelative(value: string, locale: string, now: number = Date.now()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const diff = date.getTime() - now;
  const abs = Math.abs(diff);
  const format = relativeFormat(locale);
  if (abs < 60_000) return format.format(0, "second");
  if (abs < 3_600_000) return format.format(Math.trunc(diff / 60_000), "minute");
  if (abs < 86_400_000) return format.format(Math.trunc(diff / 3_600_000), "hour");
  if (abs < 7 * 86_400_000) return format.format(Math.trunc(diff / 86_400_000), "day");
  return formatDay(value, locale);
}
