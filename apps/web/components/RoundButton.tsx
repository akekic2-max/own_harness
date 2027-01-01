import type { ReactNode } from "react";

/** Runder Knopf für Senden und Stoppen. */
export function RoundButton(props: {
  label: string;
  /** Was beim Darüberfahren steht, sonst der Name. */
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.title ?? props.label}
      className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg hover:opacity-90 active:scale-95 disabled:bg-send-off disabled:text-fg-muted [&>svg]:size-5"
    >
      {props.children}
    </button>
  );
}
