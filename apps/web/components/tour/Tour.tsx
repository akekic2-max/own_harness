"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { OverlayWindow } from "../OverlayWindow";
import { ExamplePage } from "./ExamplePage";
import { STEPS, type TourArea } from "./steps";

const CARD_WIDTH = 320;
/** Reicht für Titel, Text und Knöpfe, auch wenn der Text umbricht. */
const CARD_HEIGHT = 250;
const GAP = 14;
/** So weit ragen die Zeilen der Listen über den Rand ihres Bereichs hinaus. */
const PADDING = 12;

/**
 * Erklärt Ziele, Freigaben und Wissen von innen: Die Tour zeigt den Bereich mit einem Beispiel, hebt
 * darin eine Stelle hervor und sagt, wozu sie da ist. Ein echtes <dialog> sperrt solange alles
 * dahinter und hält den Fokus.
 */
export function Tour(props: {
  agents: Agent[];
  /** Tells the main screen which area is shown, so the sidebar marks it. */
  onArea: (area: TourArea) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const { is_admin: isAdmin } = useMe();
  // Die Bots lernen aus den Chats des Admins, und nur er kann Gelerntes rückgängig machen.
  const steps = STEPS.filter((entry) => entry.name !== "learned" || isAdmin);
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const example = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;
  const { onArea } = props;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Sonst läge der Fokus auf „Überspringen“, und Enter würde die Tour beenden.
    nextButton.current?.focus();
    return () => element?.close();
  }, []);

  useEffect(() => onArea(step.area), [step.area]);

  // Misst die Stelle neu, sobald sich ihre Größe ändert, etwa weil das Fenster schmaler wird.
  useLayoutEffect(() => {
    const target = example.current?.querySelector(`[data-tour="${step.name}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "nearest" });
    // Auf dem Handy passen nicht alle Reiter von „Wissen“ nebeneinander.
    target.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const measure = () => setSpot(target.getBoundingClientRect());
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [step.name]);

  const go = (by: number) =>
    setIndex((current) => Math.min(steps.length - 1, Math.max(0, current + by)));

  return (
    <>
      <OverlayWindow label={t("tour.example")} scrollKey={step.area} onClose={props.onClose}>
        <div ref={example}>
          <ExamplePage step={step} agents={props.agents} />
        </div>
      </OverlayWindow>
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
        )}
        <section
          style={spot ? cardPosition(spot) : undefined}
          className="absolute rounded-2xl border border-stroke bg-raised p-5 shadow-dialog"
        >
          <div aria-live="polite">
            <p className="text-xs font-medium text-fg-subtle">
              {t("tour.progress", { step: index + 1, total: steps.length })}
            </p>
            <h2 className="mt-1 text-lg font-semibold">{t(`tour.${step.name}.title`)}</h2>
            <p className="mt-1.5 text-sm text-fg-muted">{t(`tour.${step.name}.text`)}</p>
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
              ref={nextButton}
              className="btn-primary"
              onClick={() => (last ? props.onClose() : go(1))}
            >
              {t(last ? "tour.done" : "tour.next")}
            </button>
          </div>
        </section>
      </dialog>
    </>
  );
}

/** Rechts neben der Stelle, wenn dort Platz ist. Sonst darüber oder darunter. */
function cardPosition(spot: DOMRect): CSSProperties {
  const { innerWidth, innerHeight } = window;
  const width = Math.min(CARD_WIDTH, innerWidth - 2 * GAP);
  const lowerHalf = spot.top + spot.height / 2 > innerHeight / 2;

  if (spot.right + PADDING + 2 * GAP + width <= innerWidth) {
    const left = spot.right + PADDING + GAP;
    if (lowerHalf) return { width, left, bottom: innerHeight - spot.bottom - PADDING };
    return { width, left, top: spot.top - PADDING };
  }
  const centered = spot.left + (spot.width - width) / 2;
  const left = Math.min(innerWidth - width - GAP, Math.max(GAP, centered));
  // Ist die Stelle fast so hoch wie das Fenster, liegt die Karte unten auf ihr.
  if (lowerHalf && spot.top > CARD_HEIGHT) return { width, left, bottom: innerHeight - spot.top + PADDING + GAP };
  return { width, left, top: Math.min(spot.bottom + PADDING + GAP, innerHeight - CARD_HEIGHT) };
}
