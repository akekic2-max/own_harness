"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { PHONE, useMediaQuery } from "@/lib/useMediaQuery";
import { useBackButton } from "@/lib/useBackButton";
import { BackIcon, CloseIcon } from "./Icons";
import { chatSurface, iconButton, windowCloseButton } from "./ui";

/**
 * Ein Bereich wie Ziele oder Wissen. Er liegt wie der Chat neben der Liste, so bleibt der Wechsel ein Klick.
 * Die Tabs sind solange ausgeblendet. Auf dem Handy füllt er den Bildschirm.
 */
export function OverlayWindow({
  label,
  onClose,
  width = "max-w-[64rem]",
  scrollKey,
  aside,
  heading,
  main = false,
  children,
}: {
  label: string;
  onClose: () => void;
  width?: string;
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
      className={`fixed inset-0 flex animate-fade pt-(--top-gap) text-fg md:top-(--tabs-height) md:right-(--frame-gap) md:bottom-(--frame-gap) md:left-(--sidebar-width) md:z-10 md:pt-0 ${chatSurface} ${
        main ? "z-30 max-md:bg-chrome max-md:pb-(--bottom-bar-height)" : "z-40"
      }`}
    >
      <div className="relative flex min-w-0 flex-1 flex-col lg:min-w-(--chat-min-width)">
        {!phone && (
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
          <div className={`mx-auto w-full ${width} px-5 pt-4 pb-16 md:pt-8 md:pr-20 md:pl-11`}>{children}</div>
        </div>
      </div>
      {aside}
    </div>
  );
}
