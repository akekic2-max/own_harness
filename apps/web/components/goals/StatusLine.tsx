"use client";

/** Subtle inline status line with a pulsing dot, like the chat's activity line. */
export function StatusLine({ text, className = "text-sm" }: { text: string; className?: string }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={`flex items-center gap-2 text-fg-muted ${className}`}
    >
      <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-fg-muted" aria-hidden />
      {text}
    </p>
  );
}
