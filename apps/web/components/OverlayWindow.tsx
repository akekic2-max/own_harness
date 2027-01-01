"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { PHONE, useMediaQuery } from "@/lib/useMediaQuery";
import { useBackButton } from "@/lib/useBackButton";
import { BackIcon, CloseIcon } from "./Icons";
import { chatSurface, iconButton, windowCloseButton } from "./ui";

/**
 * Ein Bereich wie Ziele oder Wissen. Er liegt wie der Chat neben der Liste, so bleibt der Wechsel ein Klick.
 * Die Tabs sind solange ausgeblendet. Auf dem Handy füllt er den Bildschirm. Man verlässt ihn über die Spalte
 * links oder mit Escape, ein Kreuz hat nur, was über einem Chat aufging (`closable`).
 */
export function OverlayWindow({
  label,
  onClose,
  closable = false,
  padding = "md:px-11",
  scrollKey,
  aside,
  heading,
  main = false,
  children,
}: {
  label: string;
  onClose: () => void;
  closable?: boolean;
  /** Der Rand links und rechts vom Inhalt. */
  padding?: string;
  /** Scrolls back to the top whenever this value changes. */
  scrollKey?: string;
  /** Steht rechts neben dem Inhalt, zum Beispiel eine Vorschau. */
  aside?: ReactNode;
  /** Steht auf dem Handy oben neben dem Pfeil zurück. */
  heading?: ReactNode;
  /** Ein Bereich der Leiste unten auf dem Handy. Dort wechselt man über die Leiste statt mit einem Pfeil. */
  main?: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  const phone = useMediaQuery(PHONE);
  useBackButton(true, onClose);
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
    if (!dialog.current?.contains(document.activeElement)) (closeButton.current ?? dialog.current)?.focus();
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
      tabIndex={-1}
      aria-label={label}
      className={`fixed inset-0 flex animate-fade pt-(--top-gap) text-fg outline-none md:top-(--tabs-height) md:right-(--frame-gap) md:bottom-(--frame-gap) md:left-(--sidebar-width) md:z-10 md:pt-0 ${chatSurface} ${
        main ? "z-30 max-md:bg-chrome max-md:pb-(--bottom-bar-height)" : "z-40"
      }`}
    >
      <div className="relative flex min-w-0 flex-1 flex-col lg:min-w-(--chat-min-width)">
        {phone && !main && (
          <div className="flex shrink-0 items-center gap-1 py-2 pr-3 pl-1">
            <button
              ref={closeButton}
              type="button"
              onClick={onClose}
              aria-label={t("common.back")}
              className={iconButton}
            >
              <BackIcon className="h-6 w-6" />
            </button>
            {heading}
          </div>
        )}
        <div ref={scroller} className="flex-1 overflow-y-auto">
          {/* Mindestens so hoch wie das Fenster, damit eine Leiste am Ende der Seite ganz unten steht. */}
          <div
            className={`mx-auto relative flex min-h-full w-full max-w-[80rem] flex-col px-5 pt-4 pb-16 md:pt-8 md:pb-6 ${padding}`}
          >
            {/* Das Kreuz scrollt mit dem Titel weg, sonst läge es über den Knöpfen der Seite. */}
            {!phone && closable && (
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
            )}
            {children}
          </div>
        </div>
      </div>
      {aside}
    </div>
  );
}
