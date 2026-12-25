"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import { APP_COLOR, tint, windowCloseButton } from "./ui";

/**
 * An area such as goals or knowledge. It lies beside the sidebar like the chat, so switching areas
 * stays one click; on a phone it covers everything.
 */
export function OverlayWindow({
  label,
  onClose,
  color = APP_COLOR,
  width = "max-w-[64rem]",
  scrollKey,
  children,
}: {
  label: string;
  onClose: () => void;
  color?: string;
  width?: string;
  /** Scrolls back to the top whenever this value changes. */
  scrollKey?: string;
  children: ReactNode;
}) {
  const { t } = useT();
  const closeButton = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Escape schließt das Fenster; danach liegt der Fokus wieder dort, wo er vorher war.
  // Liegt noch ein Dialog darüber, gilt Escape nur ihm.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[aria-modal="true"]')) return;
      closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [scrollKey]);

  return (
    <div
      role="dialog"
      aria-label={label}
      style={tint(color)}
      className="tinted fixed inset-0 z-40 flex animate-fade flex-col overflow-hidden bg-pane! text-fg shadow-pane md:inset-y-2 md:right-2 md:left-(--sidebar-width) md:z-10 md:rounded-2xl"
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        title={t("common.close")}
        className={`absolute ${windowCloseButton}`}
      >
        <CloseIcon />
      </button>
      <div ref={scroller} className="flex-1 overflow-y-auto">
        <div className={`mx-auto w-full ${width} px-5 pt-14 pb-16 sm:px-10 sm:pt-12`}>{children}</div>
      </div>
    </div>
  );
}
