import type { ReactNode } from "react";
import { ChevronIcon } from "./Icons";

/** Leiser Knopf oben links, der eine Ansicht zurückführt. */
export function BackButton({
  onClick,
  disabled,
  className = "",
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`-ml-2 inline-flex h-8 items-center gap-1 rounded-lg pr-3 pl-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg ${className}`}
    >
      <ChevronIcon className="h-4 w-4 rotate-90" />
      {children}
    </button>
  );
}
