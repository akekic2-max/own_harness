import { useEffect, useRef, useState } from "react";

const GAP = 8;
const MAX_HEIGHT = 360;

type Position = { right: number; top?: number; bottom?: number; maxHeight: number };

/**
 * Ein Auswahlmenü, das fest über der Seite liegt: Es öffnet dort, wo Platz ist, und schließt beim Klick
 * daneben oder wenn sich darunter etwas bewegt. Was im Menü steht, bestimmt der Aufrufer.
 */
export function useFloatingMenu(placement: "up" | "down") {
  const [position, setPosition] = useState<Position | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = position !== null;

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) =>
      !(event.target instanceof Node && root.current?.contains(event.target));
    const onOutside = (event: Event) => {
      if (outside(event)) setPosition(null);
    };
    document.addEventListener("pointerdown", onOutside);
    window.addEventListener("scroll", onOutside, true);
    window.addEventListener("resize", onOutside);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      window.removeEventListener("scroll", onOutside, true);
      window.removeEventListener("resize", onOutside);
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
      right: window.innerWidth - rect.right,
      ...(up ? { bottom: window.innerHeight - rect.top + GAP } : { top: rect.bottom + GAP }),
      maxHeight: Math.min(MAX_HEIGHT, up ? above : below),
    });
  }

  return { root, button, open, position, show, close: () => setPosition(null) };
}
