const TIME_ZONE = "Europe/Berlin";

/** Formate zu bauen ist langsam. Deshalb wird jedes nur einmal je Sprache gebaut. */
const timestampFormats = new Map<string, Intl.DateTimeFormat>();

/** Datum und Uhrzeit in deutscher Zeit. */
export function formatTimestamp(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  let format = timestampFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, {
      timeZone: TIME_ZONE,
      dateStyle: "medium",
      timeStyle: "short",
    });
    timestampFormats.set(locale, format);
  }
  return format.format(date);
}

const dayFormats = new Map<string, { day: Intl.DateTimeFormat; dayAndYear: Intl.DateTimeFormat; year: Intl.DateTimeFormat }>();

/** Nur das Datum, in deutscher Zeit. Das Jahr steht nur dabei, wenn es nicht das laufende ist. */
export function formatDay(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  let formats = dayFormats.get(locale);
  if (!formats) {
    const day = { timeZone: TIME_ZONE, day: "numeric", month: "long" } as const;
    formats = {
      day: new Intl.DateTimeFormat(locale, day),
      dayAndYear: new Intl.DateTimeFormat(locale, { ...day, year: "numeric" }),
      year: new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, year: "numeric" }),
    };
    dayFormats.set(locale, formats);
  }
  const thisYear = formats.year.format(date) === formats.year.format(new Date());
  return (thisYear ? formats.day : formats.dayAndYear).format(date);
}

const DAY_MS = 86_400_000;

/** „heute“ oder „gestern“. Für andere Tage null, dann passt das Datum besser. */
export function dayWord(value: string, locale: string): string | null {
  const day = formatDay(value, locale);
  const now = Date.now();
  const ago = [0, 1].find((days) => day === formatDay(new Date(now - days * DAY_MS).toISOString(), locale));
  if (ago === undefined) return null;
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-ago, "day");
}

/** Wann etwas war: „Heute, 9:36“, „Gestern, 17:00“, davor nur das Datum. */
export function formatMoment(value: string, locale: string): string {
  const word = dayWord(value, locale);
  if (!word) return formatDay(value, locale);
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}, ${formatTime(value, locale)}`;
}

const timeFormats = new Map<string, Intl.DateTimeFormat>();

/** Nur die Uhrzeit, in deutscher Zeit und ohne Null davor. */
export function formatTime(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  let format = timeFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, timeStyle: "short" });
    timeFormats.set(locale, format);
  }
  return format.format(date).replace(/^0/, "");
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

const shortFormats = new Map<string, Intl.DateTimeFormat>();

/** Zeit für eine schmale Liste, in deutscher Zeit: heute die Uhrzeit, sonst Tag und Monat. */
export function formatShort(value: string, locale: string, now: Date = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  let format = shortFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { timeZone: TIME_ZONE, day: "numeric", month: "short" });
    shortFormats.set(locale, format);
  }
  const day = format.format(date);
  return day === format.format(now) ? formatTime(value, locale) : day;
}
