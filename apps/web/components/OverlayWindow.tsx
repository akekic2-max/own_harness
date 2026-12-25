"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import { APP_COLOR, tint, windowCloseButton, windowPane } from "./ui";

/** Full-screen window with banner and close button, used by the areas of the sidebar. */
export function OverlayWindow({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Escape schließt das Fenster; danach liegt der Fokus wieder dort, wo er vorher war.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      style={{ ...tint(APP_COLOR), backgroundColor: "var(--pane)" }}
      className={windowPane}
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        title={t("common.close")}
        className={`absolute! ${windowCloseButton}`}
      >
        <CloseIcon />
      </button>
      <div className="relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto w-full relative max-w-[64rem] px-10 pt-12 pb-16">{children}</div>
      </div>
    </div>
  );
}
