"use client";

import { useState, type ReactNode } from "react";
import { listRow } from "./ui";

/** One row: a title and, if needed, one line about it. A click opens the rest right below. */
export function ListRow({
  icon,
  title,
  line,
  meta,
  action,
  startOpen = false,
  className = "",
  children,
}: {
  icon?: ReactNode;
  title: string;
  line?: ReactNode;
  meta?: ReactNode;
  /** Ein eigener Knopf am Ende der Zeile. */
  action?: ReactNode;
  startOpen?: boolean;
  className?: string;
  /** Built only while the row is open. */
  children: () => ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <li>
      <div className={`${listRow} hover:bg-hover ${className}`}>
        {/* Anklicken lässt sich die ganze Zeile. Nur der Knopf am Ende liegt darüber. */}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="-mx-3.5 -my-2.5 flex min-w-0 flex-1 items-center gap-4 rounded-2xl px-3.5 py-2.5 text-left"
        >
          {icon}
          <span className="min-w-0 flex-1">
            <span className={`block text-row font-semibold ${open ? "wrap-anywhere" : "truncate"}`}>{title}</span>
            {line && <span className="block truncate text-fg-muted">{line}</span>}
          </span>
          {meta && <span className="text-sm whitespace-nowrap text-fg-muted max-sm:hidden">{meta}</span>}
        </button>
        {action}
      </div>
      {open && <div className={`animate-fade pt-2 pb-5 ${icon ? "sm:pl-15.5" : ""}`}>{children()}</div>}
    </li>
  );
}
