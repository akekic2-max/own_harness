"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ModelChoice, Provider, ProviderModel } from "@/lib/api";
import { CheckIcon, ChevronIcon } from "./Icons";

type Option = { value: string; label: string; hint?: string };

type Props = {
  value: ModelChoice;
  providers: Provider[];
  onChange: (choice: ModelChoice) => void;
  label: string;
  /** "pill" sits inside the composer, "field" inside forms such as the settings dialog. */
  variant?: "pill" | "field";
  /** Preferred direction; flips automatically when there is not enough room. */
  placement?: "up" | "down";
};

const MENU_MAX_HEIGHT = 320;
const MENU_GAP = 8;

const EFFORT_LABELS: Record<string, string> = {
  none: "Aus",
  minimal: "Minimal",
  low: "Niedrig",
  medium: "Mittel",
  high: "Hoch",
  xhigh: "Sehr hoch",
  max: "Maximal",
};

type MenuPosition = { right: number; top?: number; bottom?: number; maxHeight: number };

function effortLabel(effort: string | null): string {
  if (!effort) return "Standard";
  return EFFORT_LABELS[effort] ?? effort;
}

function selectedModel(providers: Provider[], choice: ModelChoice): ProviderModel | undefined {
  return providers
    .find((provider) => provider.key === choice.provider)
    ?.models.find((model) => model.id === choice.model);
}

/** Thinking-effort picker, shown only for models that advertise reasoning efforts. */
export function EffortSelect({ value, providers, onChange, label, variant = "field", placement = "down" }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    // The menu is fixed to the viewport, so close it when anything around it moves.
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

  const model = selectedModel(providers, value);
  const efforts = model?.efforts ?? [];
  const defaultEffort = model?.default_effort ?? null;
  const options: Option[] = [
    {
      value: "",
      label: "Standard",
      ...(defaultEffort ? { hint: `(Modell-Standard: ${effortLabel(defaultEffort)})` } : {}),
    },
    ...efforts.map((effort) => ({ value: effort, label: effortLabel(effort) })),
  ];
  const current = value.effort && efforts.includes(value.effort) ? value.effort : "";
  const currentLabel = effortLabel(current || null);
  const optionId = (effort: string) => `${listId}-${effort || "standard"}`;

  useEffect(() => {
    if (open && active !== null) {
      document.getElementById(`${listId}-${active || "standard"}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [open, active, listId]);

  if (efforts.length === 0) return null;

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
    setActive(options.some((option) => option.value === current) ? current : "");
    setOpen(true);
  };

  const choose = (option: Option) => {
    setOpen(false);
    button.current?.focus();
    if (option.value === current) return;
    onChange({ provider: value.provider, model: value.model, effort: option.value || null });
  };

  const move = (step: number) => {
    if (options.length === 0) return;
    const index = options.findIndex((option) => option.value === active);
    const next = index === -1 ? 0 : (index + step + options.length) % options.length;
    setActive(options[next].value);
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
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = options.find((entry) => entry.value === active);
      if (option) choose(option);
    }
  };

  const trigger =
    variant === "pill"
      ? "rounded-full px-3 py-1.5 text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg"
      : "rounded-lg border border-stroke bg-card px-2.5 py-1.5 hover:bg-hover";
  const triggerText = variant === "pill" ? `Denken: ${currentLabel}` : currentLabel;

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={button}
        type="button"
        aria-label={`${label}: ${triggerText}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active !== null ? optionId(active) : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`flex max-w-full cursor-pointer items-center gap-1 text-sm ${trigger}`}
      >
        <span className="truncate">{triggerText}</span>
        <ChevronIcon className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && position && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          style={position}
          className="fixed z-50 w-64 overflow-y-auto rounded-2xl border border-stroke bg-pane p-1.5 shadow-xl shadow-black/20 [scrollbar-color:var(--stroke)_transparent] [scrollbar-width:thin]"
        >
          {options.map((option) => {
            const selected = option.value === current;
            return (
              <li
                key={option.value || "standard"}
                id={optionId(option.value)}
                role="option"
                aria-selected={selected}
                onPointerEnter={() => setActive(option.value)}
                onClick={() => choose(option)}
                className={`flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm ${
                  active === option.value ? "bg-hover" : ""
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.hint && <span className="shrink-0 text-xs text-fg-muted">{option.hint}</span>}
                {selected && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-accent" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
