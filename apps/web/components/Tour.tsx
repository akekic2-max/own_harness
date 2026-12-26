"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useT } from "@/lib/i18n";

/** Die Stationen in ihrer Reihenfolge. Jede zeigt auf das Element mit demselben `data-tour`. */
const STOPS = ["bots", "chat", "knowledge", "goals", "approvals", "profile"] as const;

export type TourStop = (typeof STOPS)[number];

const CARD_WIDTH = 320;
/** Reicht für Titel, Text und Knöpfe, auch wenn der Text umbricht. */
const CARD_HEIGHT = 230;
const GAP = 14;
const PADDING = 4;

/**
 * Führt Station für Station durch den Hauptbildschirm: Die Stelle bleibt hell, daneben steht, wozu
 * sie da ist. Ein echtes <dialog> sperrt solange die Oberfläche dahinter und hält den Fokus.
 */
export function Tour(props: { onStop: (stop: TourStop) => void; onClose: () => void }) {
  const { t } = useT();
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const onStop = useRef(props.onStop);
  onStop.current = props.onStop;
  const stop = STOPS[index];
  const last = index === STOPS.length - 1;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  // Auf dem Handy muss für manche Stationen erst das Menü auf- oder zugehen.
  useLayoutEffect(() => onStop.current(stop), [stop]);

  // Misst die Stelle neu, sobald sie sich verschiebt, etwa weil die Liste der Bots nachlädt.
  useEffect(() => {
    const target = document.querySelector(`[data-tour="${stop}"]`);
    if (!target) return;
    const measure = () => setSpot(target.getBoundingClientRect());
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stop]);

  const go = (step: number) =>
    setIndex((current) => Math.min(STOPS.length - 1, Math.max(0, current + step)));

  return (
    <dialog
      ref={dialog}
      aria-label={t("tour.label")}
      onCancel={props.onClose}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") go(1);
        if (event.key === "ArrowLeft") go(-1);
      }}
      className="fixed inset-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent text-fg backdrop:bg-transparent"
    >
      {spot && (
        <>
          <div
            aria-hidden
            style={{
              left: spot.left - PADDING,
              top: spot.top - PADDING,
              width: spot.width + 2 * PADDING,
              height: spot.height + 2 * PADDING,
            }}
            className="absolute rounded-xl shadow-[0_0_0_200vmax_var(--scrim)] ring-2 ring-accent transition-all duration-200"
          />
          <section
            style={cardPosition(spot)}
            className="absolute rounded-2xl border border-stroke bg-raised p-5 shadow-dialog"
          >
            <div aria-live="polite">
              <p className="text-xs font-medium text-fg-subtle">
                {t("tour.progress", { step: index + 1, total: STOPS.length })}
              </p>
              <h2 className="mt-1 text-lg font-semibold">{t(`tour.${stop}.title`)}</h2>
              <p className="mt-1.5 text-sm text-fg-muted">{t(`tour.${stop}.text`)}</p>
            </div>
            <div className="mt-5 flex items-center gap-2">
              {!last && (
                <button
                  type="button"
                  onClick={props.onClose}
                  className="text-sm font-medium text-fg-muted hover:text-fg"
                >
                  {t("tour.skip")}
                </button>
              )}
              <span className="flex-1" />
              {index > 0 && (
                <button type="button" className="btn-secondary" onClick={() => go(-1)}>
                  {t("tour.back")}
                </button>
              )}
              <button
                type="button"
                autoFocus
                className="btn-primary"
                onClick={() => (last ? props.onClose() : go(1))}
              >
                {t(last ? "tour.done" : "tour.next")}
              </button>
            </div>
          </section>
        </>
      )}
    </dialog>
  );
}

/** Rechts neben der Stelle, wenn dort Platz ist. Sonst darüber oder darunter. */
function cardPosition(spot: DOMRect): CSSProperties {
  const { innerWidth, innerHeight } = window;
  const width = Math.min(CARD_WIDTH, innerWidth - 2 * GAP);
  const lowerHalf = spot.top + spot.height / 2 > innerHeight / 2;

  if (spot.right + 2 * GAP + width <= innerWidth) {
    const left = spot.right + GAP;
    if (lowerHalf) return { width, left, bottom: innerHeight - spot.bottom - PADDING };
    return { width, left, top: spot.top - PADDING };
  }
  const centered = spot.left + (spot.width - width) / 2;
  const left = Math.min(innerWidth - width - GAP, Math.max(GAP, centered));
  if (lowerHalf) return { width, left, bottom: innerHeight - spot.top + GAP };
  return { width, left, top: Math.min(spot.bottom + GAP, innerHeight - CARD_HEIGHT) };
}
