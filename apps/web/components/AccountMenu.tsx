"use client";

import type { ReactNode } from "react";
import { UpDownIcon } from "./Icons";
import { useFloatingMenu } from "./useFloatingMenu";

/**
 * Der Knopf mit dem Namen unten links und sein Menü. Was darin steht, kommt als Abschnitte von außen, einer unter
 * dem anderen. Ein Klick auf einen Eintrag schließt das Menü.
 */
export function AccountMenu(props: {
  name: string;
  /** Steht klein unter dem Namen, zum Beispiel der gewählte PC. */
  subline: string;
  label: string;
  children: ReactNode;
}) {
  const { root, button, open, position, show, close, onEscape } = useFloatingMenu("up", "left");
  return (
    <div ref={root} onKeyDown={onEscape} className="min-w-0">
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : show())}
        aria-label={props.label}
        aria-expanded={open}
        className="flex h-12 max-w-full min-w-0 items-center gap-2 rounded-full pr-2.5 pl-1.5 text-left hover:bg-hover aria-expanded:bg-picked-area"
      >
        <span className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full bg-profile text-sm font-semibold text-on-badge">
          {props.name.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-base leading-tight font-medium">{props.name}</span>
          <span className="block truncate text-xs text-fg-muted">{props.subline}</span>
        </span>
        <UpDownIcon className="h-4.5 w-4.5 shrink-0 text-fg-muted" />
      </button>
      {position && (
        <div
          style={{ ...position, maxHeight: "calc(100dvh - 6rem)" }}
          onClick={(event) => (event.target as Element).closest("button") && close()}
          className="fixed z-50 w-85 max-w-[calc(100vw-1.5rem)] animate-pop space-y-3 overflow-y-auto rounded-3xl bg-raised p-2.5 shadow-pop"
        >
          {props.children}
        </div>
      )}
    </div>
  );
}
