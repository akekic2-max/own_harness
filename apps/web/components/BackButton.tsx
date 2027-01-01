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
      className={`-ml-2 inline-flex h-8 items-center gap-1.5 self-start rounded-full pr-3 pl-2 text-base font-medium hover:bg-hover ${className}`}
    >
      <ChevronIcon className="h-4.5 w-4.5 rotate-90" />
      {children}
    </button>
  );
}
