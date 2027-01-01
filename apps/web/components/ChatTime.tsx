"use client";

import { formatMoment } from "@/lib/dates";
import { useT } from "@/lib/i18n";

// Nach so langer Pause steht die Zeit wieder da.
const PAUSE_MS = 60 * 60 * 1000;

/** Wann weitergeschrieben wurde. Steht über der ersten Nachricht und nach jeder längeren Pause. */
export function ChatTime({ at, previous }: { at?: string; previous?: string }) {
  const { locale } = useT();
  if (!at) return null;
  if (previous && Date.parse(at) - Date.parse(previous) < PAUSE_MS) return null;
  return (
    <time dateTime={at} className="mb-1.5 self-center text-[0.875rem] text-fg-muted">
      {formatMoment(at, locale)}
    </time>
  );
}
