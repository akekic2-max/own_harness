"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ModelChoice, Provider } from "@/lib/api";
import { CheckIcon, ChevronIcon } from "./Icons";
import { effortLabel } from "./ModelSelect";

type Props = {
  value: ModelChoice;
  providers: Provider[];
  onChange: (choice: ModelChoice) => void;
  /** "pill" sits next to the model in the composer, "field" inside forms. */
  variant?: "pill" | "field";
  placement?: "up" | "down";
};

/** Short chip labels, e.g. "Med" next to the model name. */
const SHORT: Record<string, string> = {
  none: "Off",
  minimal: "Min",
  low: "Low",
  medium: "Med",
  high: "High",
  xhigh: "XHigh",
  max: "Max",
};

const MENU_GAP = 8;
const MENU_MAX_HEIGHT = 360;

type MenuPosition = { right: number; top?: number; bottom?: number; maxHeight: number };

/** Compact reasoning-effort picker shown next to the model; only for models that report efforts. */
export function EffortSelect({ value, providers, onChange, variant = "pill", placement = "up" }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const model = providers.find((p) => p.key === value.provider)?.models.find((m) => m.id === value.model);
  const efforts = model?.efforts ?? [];
  const defaultEffort = model?.default_effort ?? null;
  const options: (string | null)[] = [null, ...efforts];
  const current = value.effort ?? null;

  // Das Menü liegt fest auf der Seite. Bewegt sich etwas darunter, schließt es, statt falsch zu
  // stehen.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onMove = (event: Event) => {
      if (!(event.target instanceof Node && root.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  if (!model || efforts.length === 0) return null;

  const chip = current
    ? (SHORT[current] ?? effortLabel(current))
    : defaultEffort
      ? (SHORT[defaultEffort] ?? effortLabel(defaultEffort))
      : "Auto";

  // Öffnet nach oben oder unten, je nachdem, wo genug Platz ist.
  const show = () => {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - MENU_GAP * 2;
    const above = rect.top - MENU_GAP * 2;
    const up = placement === "up" ? above >= Math.min(MENU_MAX_HEIGHT, below) : below < Math.min(MENU_MAX_HEIGHT, above);
    setPosition({
      right: window.innerWidth - rect.right,
      ...(up ? { bottom: window.innerHeight - rect.top + MENU_GAP } : { top: rect.bottom + MENU_GAP }),
      maxHeight: Math.min(MENU_MAX_HEIGHT, up ? above : below),
    });
    setActive(Math.max(0, options.indexOf(current)));
    setOpen(true);
  };

  const choose = (effort: string | null) => {
    setOpen(false);
    button.current?.focus();
    if (effort !== current) onChange({ ...value, effort });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    if (event.key === "Escape" || event.key === "Tab") {
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (index + step + options.length) % options.length);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(options[active]);
    }
  };

  const trigger =
    variant === "pill"
      ? "rounded-full bg-hover px-2.5 py-1 text-xs font-medium text-fg-muted hover:bg-active hover:text-fg aria-expanded:bg-active aria-expanded:text-fg"
      : "rounded-lg border border-stroke-strong bg-card px-3 py-[0.3125rem] text-sm font-medium hover:bg-active aria-expanded:bg-active";

  return (
    <div ref={root} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-label={`Effort: ${current ? effortLabel(current) : "Default"}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`flex cursor-pointer items-center gap-1 ${trigger}`}
      >
        {chip}
        <ChevronIcon className={`h-3 w-3 shrink-0 opacity-60 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && position && (
        <div
          style={position}
          className="fixed z-50 w-56 overflow-y-auto rounded-xl border border-stroke bg-raised p-1 shadow-pop animate-pop"
        >
          <div className="border-b border-stroke px-2.5 pt-1.5 pb-2 text-xs font-medium text-fg-subtle">
            Effort · {model.label}
          </div>
          <ul id={listId} role="listbox" aria-label="Effort" className="pt-1">
            {options.map((effort, index) => {
              const selected = effort === current;
              return (
                <li
                  key={effort ?? "default"}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={selected}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => choose(effort)}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${
                    active === index ? "bg-hover" : ""
                  }`}
                >
                  <span className="flex-1">
                    {effort ? effortLabel(effort) : "Default"}
                    {!effort && defaultEffort && (
                      <span className="text-fg-muted"> ({effortLabel(defaultEffort)})</span>
                    )}
                  </span>
                  {selected && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-fg-muted" />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
