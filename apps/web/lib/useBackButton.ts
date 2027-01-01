"use client";

import { useEffect, useRef } from "react";
import { PHONE, useMediaQuery } from "./useMediaQuery";

/** Was auf dem Handy gerade übereinander offen ist, das oberste zuletzt. */
const layers: { close: () => void }[] = [];
// So viele Schritte zurück kennt der Browser von uns. „leaving“ heißt: Den nächsten gehen wir selbst.
let steps = 0;
let leaving = false;
let planned = false;

/**
 * „Zurück“ am Handy, als Taste oder Wischen, schließt das oberste Fenster. Ohne das würde es gleich die ganze
 * App verlassen. Dafür bekommt jedes offene Fenster einen eigenen Schritt im Verlauf des Browsers.
 */
export function useBackButton(open: boolean, onBack: () => void) {
  const phone = useMediaQuery(PHONE);
  const latest = useRef(onBack);
  latest.current = onBack;
  const active = open && phone;

  useEffect(() => {
    if (!active) return;
    const layer = { close: () => latest.current() };
    layers.push(layer);
    plan();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      plan();
    };
  }, [active]);
}

// Öffnet und schließt ein Klick mehreres zugleich, zählt nur das Ergebnis.
function plan() {
  if (planned) return;
  planned = true;
  queueMicrotask(() => {
    planned = false;
    window.addEventListener("popstate", onPop);
    for (; steps < layers.length; steps += 1) window.history.pushState(null, "");
    if (steps === layers.length) return;
    leaving = true;
    window.history.go(layers.length - steps);
    steps = layers.length;
  });
}

function onPop() {
  if (leaving) {
    leaving = false;
    return;
  }
  steps = Math.max(0, steps - 1);
  layers.at(-1)?.close();
}
