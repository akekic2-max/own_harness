"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ModelChoice, Provider } from "@/lib/api";
import { CheckIcon, ChevronIcon } from "./Icons";

type Option = {
  value: string;
  label: string;
  disabled: boolean;
  efforts: string[];
  defaultEffort: string | null;
};
type Group = { key: string; label: string; options: Option[] };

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

const MENU_MAX_HEIGHT = 360;

/** Display labels (English, as OpenCode names them) for the reasoning efforts OpenCode reports per model. */
const EFFORT_LABELS: Record<string, string> = {
  none: "None",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

export const effortLabel = (effort: string) => EFFORT_LABELS[effort] ?? effort;
const MENU_GAP = 8;

type MenuPosition = { right: number; top?: number; bottom?: number; maxHeight: number };

const encode = (choice: ModelChoice) => `${choice.provider}|${choice.model}`;

function decode(value: string): ModelChoice {
  const [provider, ...rest] = value.split("|");
  return { provider, model: rest.join("|") };
}

function withSupportedEffort(providers: Provider[], choice: ModelChoice, effort?: string | null): ModelChoice {
  const supported =
    providers
      .find((p) => p.key === choice.provider)
      ?.models.find((m) => m.id === choice.model)?.efforts ?? [];
  return { ...choice, effort: effort && supported.includes(effort) ? effort : null };
}

function buildGroups(providers: Provider[]): Group[] {
  return providers.map((provider) => {
    const disabled = provider.status !== "ready";
    return {
      key: provider.key,
      label: `${provider.label}${disabled ? " (nicht verbunden)" : ""}`,
      options: [
        {
          value: `${provider.key}|`,
          label: "Standardmodell",
          disabled,
          efforts: [],
          defaultEffort: null,
        },
        ...provider.models.map((model) => ({
          value: `${provider.key}|${model.id}`,
          label: model.label,
          disabled,
          efforts: model.efforts ?? [],
          defaultEffort: model.default_effort ?? null,
        })),
      ],
    };
  });
}

/** Model picker styled like the rest of the UI (the native select list cannot be themed). */
export function ModelSelect({ value, providers, onChange, label, variant = "field", placement = "down" }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const groups = buildGroups(providers);
  const enabled = groups.flatMap((g) => g.options).filter((o) => !o.disabled);
  const current = encode(value);
  const modelLabel =
    groups.flatMap((g) => g.options).find((o) => o.value === current)?.label ??
    (value.model || "Standardmodell");
  const currentLabel = value.effort ? `${modelLabel} · ${effortLabel(value.effort)}` : modelLabel;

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

  useEffect(() => {
    if (open && active) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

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
    setActive(enabled.some((o) => o.value === current) ? current : (enabled[0]?.value ?? null));
    setOpen(true);
  };

  const choose = (option: Option, effort?: string | null) => {
    if (option.disabled) return;
    setOpen(false);
    button.current?.focus();
    const next =
      effort === undefined
        ? withSupportedEffort(providers, decode(option.value), value.effort)
        : { ...decode(option.value), effort };
    if (option.value !== current || (next.effort ?? null) !== (value.effort ?? null)) onChange(next);
  };

  const move = (step: number) => {
    if (enabled.length === 0) return;
    const index = enabled.findIndex((o) => o.value === active);
    const next = index === -1 ? 0 : (index + step + enabled.length) % enabled.length;
    setActive(enabled[next].value);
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
      const option = enabled.find((o) => o.value === active);
      if (option) choose(option);
    }
  };

  const trigger =
    variant === "pill"
      ? "rounded-full px-3 py-1.5 text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-hover aria-expanded:text-fg"
      : "rounded-lg border border-stroke bg-card px-2.5 py-1.5 hover:bg-hover";

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={button}
        type="button"
        aria-label={`${label}: ${currentLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`flex max-w-full cursor-pointer items-center gap-1 text-sm ${trigger}`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronIcon className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && position && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          style={position}
          className="fixed z-50 w-72 overflow-y-auto rounded-2xl border border-stroke bg-pane p-1.5 shadow-xl shadow-black/20 [scrollbar-color:var(--stroke)_transparent] [scrollbar-width:thin]"
        >
          {groups.map((group) => (
            <li key={group.key} role="presentation">
              <div className="px-2.5 pt-2 pb-1 text-xs font-medium text-fg-muted">{group.label}</div>
              <ul role="group" aria-label={group.label}>
                {group.options.map((option) => {
                  const selected = option.value === current;
                  const row = (
                    <li
                      key={option.value}
                      id={`${listId}-${option.value}`}
                      role="option"
                      aria-selected={selected}
                      aria-disabled={option.disabled || undefined}
                      onPointerEnter={() => !option.disabled && setActive(option.value)}
                      onClick={() => choose(option)}
                      className={`flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm ${
                        option.disabled ? "cursor-not-allowed text-fg-muted opacity-50" : "cursor-pointer"
                      } ${active === option.value ? "bg-hover" : ""}`}
                    >
                      <span className="min-w-0 flex-1 truncate">{option.label}</span>
                      {option.efforts.length > 0 && !(selected || active === option.value) && (
                        <span className="shrink-0 text-xs text-fg-muted">Reasoning</span>
                      )}
                      {selected && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-accent" />}
                    </li>
                  );
                  const rows = [row];
                  if (option.efforts.length > 0 && !option.disabled && (selected || active === option.value)) {
                    const currentEffort = selected ? (value.effort ?? null) : null;
                    rows.push(
                      <li
                        key={`${option.value}-effort`}
                        role="presentation"
                        onPointerEnter={() => setActive(option.value)}
                        className="px-2.5 pt-0.5 pb-2"
                      >
                        <div className="mb-1 text-xs text-fg-muted">
                          Reasoning effort
                          {option.defaultEffort && ` (Default: ${effortLabel(option.defaultEffort)})`}
                        </div>
                        <div role="group" aria-label={`Denkaufwand für ${option.label}`} className="flex flex-wrap gap-1">
                          {[null, ...option.efforts].map((effort) => {
                            const on = selected && currentEffort === effort;
                            return (
                              <button
                                key={effort ?? "default"}
                                type="button"
                                aria-pressed={on}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  choose(option, effort);
                                }}
                                className={`rounded-full border px-2 py-0.5 text-xs ${
                                  on
                                    ? "border-transparent bg-accent text-accent-fg"
                                    : "border-stroke text-fg-muted hover:bg-hover hover:text-fg"
                                }`}
                              >
                                {effort ? effortLabel(effort) : "Default"}
                              </button>
                            );
                          })}
                        </div>
                      </li>,
                    );
                  }
                  return rows;
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
