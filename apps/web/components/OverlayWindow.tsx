"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import { chatSurface, windowCloseButton } from "./ui";

/**
 * Ein Bereich wie Ziele oder Wissen. Er liegt wie der Chat neben der Liste, so bleibt der Wechsel ein Klick.
 * Die Tabs sind solange ausgeblendet.
 */
export function OverlayWindow({
  label,
  onClose,
  width = "max-w-[64rem]",
  scrollKey,
  aside,
  children,
}: {
  label: string;
  onClose: () => void;
  width?: string;
  /** Scrolls back to the top whenever this value changes. */
  scrollKey?: string;
  /** Steht rechts neben dem Inhalt, zum Beispiel eine Vorschau. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useT();
  const closeButton = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Schon beim ersten Zeichnen gemerkt, denn ein Feld im Fenster kann den Fokus gleich danach holen.
  const [previous] = useState(() => document.activeElement);
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Escape schließt das Fenster; danach liegt der Fokus wieder dort, wo er vorher war.
  // Liegt noch ein Dialog darüber, gilt Escape nur ihm.
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[aria-modal="true"]')) return;
      closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [previous]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [scrollKey]);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-label={label}
      className={`fixed inset-x-0 top-(--tabs-height) bottom-0 z-40 flex animate-fade text-fg md:right-(--frame-gap) md:bottom-(--frame-gap) md:left-(--sidebar-width) md:z-10 ${chatSurface}`}
    >
      <div className="relative flex min-w-0 flex-1 flex-col lg:min-w-(--chat-min-width)">
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          title={t("common.close")}
          className={windowCloseButton}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
        <div ref={scroller} className="flex-1 overflow-y-auto">
          <div className={`mx-auto w-full ${width} px-5 pt-16 pb-16 sm:pt-8 sm:pr-20 sm:pl-11`}>{children}</div>
        </div>
      </div>
      {aside}
    </div>
  );
}
