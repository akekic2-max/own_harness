"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { DEFAULT_PREFERENCES } from "@/lib/preferences";

/** Wie schmal und wie breit ein Bereich rechts werden darf, und womit er beginnt. */
export type PaneSize = { min: number; max: number; start: number };

/** Bots einer Gruppe. */
export const GROUP_SIZE: PaneSize = { min: 280, max: 720, start: DEFAULT_PREFERENCES.groupWidth };
/** Vorschau und Bibliothek: Eine E-Mail, ein Text oder ein Bild braucht mehr Platz. */
export const WORK_SIZE: PaneSize = { min: 360, max: 1100, start: DEFAULT_PREFERENCES.sideWidth };

// So schmal darf der Chat daneben höchstens werden. Derselbe Wert steht als „--chat-min-width“ in globals.css.
const CHAT_MIN_WIDTH = 350;
// Ein Druck auf eine Pfeiltaste ändert die Breite um so viele Pixel.
const KEY_STEP = 24;

/**
 * Bereich rechts neben dem Chat. Seine linke Kante lässt sich mit der Maus oder den Pfeiltasten verschieben. Auf
 * dem Handy füllt er den ganzen Bildschirm.
 */
export function SidePane({
  label,
  size,
  width,
  onResize,
  children,
}: {
  label: string;
  size: PaneSize;
  width: number;
  onResize: (width: number) => void;
  children: ReactNode;
}) {
  const { t } = useT();
  const pane = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  // In einem schmalen Fenster ist der Bereich schmaler als gewünscht. Gerechnet wird deshalb mit dem, was zu
  // sehen ist, sonst passierte beim Ziehen zuerst nichts.
  const shownWidth = () => pane.current?.offsetWidth ?? width;

  function resizeTo(next: number) {
    const room = (pane.current?.parentElement?.clientWidth ?? Infinity) - CHAT_MIN_WIDTH;
    onResize(Math.round(Math.max(size.min, Math.min(size.max, room, next))));
  }

  // „setPointerCapture“ hält die Maus am Griff fest, auch wenn sie über eine E-Mail in der Vorschau fährt.
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width: shownWidth() };
    setDragging(true);
  }

  function endDrag() {
    drag.current = null;
    setDragging(false);
  }

  return (
    <aside
      ref={pane}
      aria-label={label}
      style={{ width, minWidth: size.min }}
      className="flex flex-col bg-ground max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full! max-md:animate-fade max-md:pt-(--top-gap) max-md:pb-(--bottom-gap) md:relative"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t("agent.panel.resizeAria")}
        aria-valuemin={size.min}
        aria-valuemax={size.max}
        aria-valuenow={width}
        tabIndex={0}
        title={t("agent.panel.resizeTitle")}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (drag.current) resizeTo(drag.current.width + drag.current.x - event.clientX);
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => onResize(size.start)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          resizeTo(shownWidth() + (event.key === "ArrowLeft" ? KEY_STEP : -KEY_STEP));
        }}
        className="group absolute inset-y-0 left-0 z-10 flex w-4 -translate-x-1/2 cursor-col-resize touch-none items-center justify-center outline-none max-md:hidden"
      >
        {/* Der Griff ist immer zu sehen, damit man weiß, dass sich die Breite ändern lässt. */}
        <span
          className={`h-10 w-1.5 rounded-full transition-colors group-hover:bg-fg-muted group-focus-visible:bg-fg ${
            dragging ? "bg-fg" : "bg-stroke-strong"
          }`}
        />
      </div>
      {children}
    </aside>
  );
}

/** Kopf eines Bereichs: Bild, Überschrift, ein Satz dazu und die Knöpfe rechts. */
export function PaneHeader(props: {
  figure?: ReactNode;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <header
      className={`flex shrink-0 items-center gap-3 py-3 pr-3 pl-5 md:pr-4 ${
        props.figure ? "md:h-21.5 md:pt-4 md:pb-5 md:pl-6" : "md:pt-6 md:pb-2.5 md:pl-5.5"
      }`}
    >
      {props.figure}
      <div className="min-w-0 flex-1">
        <h2 className={`truncate font-semibold ${props.figure ? "text-xl" : "text-xl md:text-lg"}`}>{props.title}</h2>
        {props.text && (
          <p title={props.text} className="truncate text-sm text-fg-muted">
            {props.text}
          </p>
        )}
      </div>
      {props.children}
    </header>
  );
}
