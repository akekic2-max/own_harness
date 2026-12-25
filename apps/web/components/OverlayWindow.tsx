"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import { windowBanner, windowBannerHeight, windowCloseButton } from "./ui";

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
      className="fixed inset-0 z-40 flex animate-fade flex-col overflow-hidden bg-chrome text-fg"
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        title={t("common.close")}
        className={`${windowCloseButton} z-20`}
      >
        <CloseIcon />
      </button>
      <div className="relative z-10 flex-1 overflow-y-auto">
        <div
          aria-hidden
          className={`${windowBannerHeight} w-full`}
          style={{ backgroundImage: windowBanner("var(--accent)") }}
        />
        <div className="mx-auto w-full max-w-[49rem] px-6 pt-5 pb-16">{children}</div>
      </div>
    </div>
  );
}
