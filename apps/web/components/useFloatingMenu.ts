import { useEffect, useRef, useState, type KeyboardEvent } from "react";

const GAP = 8;
const MAX_HEIGHT = 360;

type Position = { left?: number; right?: number; top?: number; bottom?: number; maxHeight: number };

/**
 * Ein Auswahlmenü, das fest über der Seite liegt: Es öffnet dort, wo Platz ist, und schließt beim Klick
 * daneben oder wenn sein Knopf wegrollt. Was im Menü steht und an welcher Kante des Knopfs es liegt, bestimmt
 * der Aufrufer.
 */
export function useFloatingMenu(placement: "up" | "down", align: "left" | "right" = "right") {
  const [position, setPosition] = useState<Position | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    const close = () => {
      // Ein offenes Textfeld im Menü speichert, sobald man es verlässt. Das muss vor dem Schließen passieren.
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && root.current?.contains(focused)) focused.blur();
      setPosition(null);
    };
    const onPointerDown = (event: Event) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) close();
    };
    // Rollt nur der Chat daneben, etwa während der Bot schreibt, bleibt das Menü offen.
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(button.current)) close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  // Öffnet nach oben oder unten, je nachdem, wo genug Platz ist.
  function show() {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - GAP * 2;
    const above = rect.top - GAP * 2;
    const up =
      placement === "up" ? above >= Math.min(MAX_HEIGHT, below) : below < Math.min(MAX_HEIGHT, above);
    setPosition({
      ...(align === "left" ? { left: rect.left } : { right: window.innerWidth - rect.right }),
      ...(up ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
      maxHeight: Math.min(MAX_HEIGHT, up ? above : below),
    });
  }

  const close = () => setPosition(null);

  // Escape schließt nur das Menü, nicht auch das Fenster darum.
  function onEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    close();
    button.current?.focus();
  }

  return { root, button, open, position, show, close, onEscape };
}
