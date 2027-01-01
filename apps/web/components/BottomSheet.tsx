"use client";

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { useBackButton } from "@/lib/useBackButton";

// So weit muss man das Blatt nach unten ziehen, damit es zugeht. Davor federt es zurück.
const CLOSE_DISTANCE = 120;

/**
 * Blatt, das sich auf dem Handy von unten über den Chat schiebt. Man schließt es mit dem Kreuz darin, mit einem
 * Tipp daneben oder indem man es am oberen Rand hinunterzieht. Ein echtes <dialog> sperrt alles dahinter.
 */
export function BottomSheet(props: { label: string; onClose: () => void; children: ReactNode }) {
  const { t } = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);
  useBackButton(true, props.onClose);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  // Gezogen wird am Griff oder am Kopf. Auf einem Knopf gilt der Finger dem Knopf.
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (!target.closest("header, [data-grabber]") || target.closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = event.clientY;
  }

  function endDrag() {
    if (start.current === null) return;
    start.current = null;
    if (offset > CLOSE_DISTANCE) props.onClose();
    else setOffset(0);
  }

  return (
    <dialog
      ref={dialog}
      aria-modal="true"
      aria-label={props.label}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
      className="fixed inset-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent text-fg backdrop:bg-transparent"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.close")}
        onClick={props.onClose}
        className="absolute inset-0 w-full scrim animate-fade"
      />
      <div
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (start.current !== null) setOffset(Math.max(0, event.clientY - start.current));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="absolute inset-x-0 bottom-0 h-[86dvh] animate-sheet"
      >
        <div
          style={{ transform: `translateY(${offset}px)` }}
          className={`flex h-full flex-col overflow-hidden rounded-t-3xl bg-ground shadow-dialog [&_header]:touch-none ${
            offset === 0 ? "transition-transform" : ""
          }`}
        >
          <div data-grabber className="flex h-5 shrink-0 touch-none items-end justify-center">
            <span className="h-1.5 w-10 rounded-full bg-stroke-strong" />
          </div>
          {props.children}
        </div>
      </div>
    </dialog>
  );
}
