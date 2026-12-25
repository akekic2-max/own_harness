"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandColor } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** More colours than this get too narrow to read in one row. */
const MAX_MAIN_COLORS = 7;

/** Dark text on light colours and white on dark ones, so text is readable on every brand colour. */
export function textOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? "#1b1b1c" : "#ffffff";
}

/** This fixed role arrives translated by the backend, so both languages count. */
const GRADIENT_ROLES = ["Verlauf", "Gradient"];

/** Colours with a role of their own are shown large, gradient and other colours small below. */
export function splitColors(colors: BrandColor[]) {
  const withRole = colors.filter((color) => color.role && !GRADIENT_ROLES.includes(color.role));
  const main = (withRole.length > 0 ? withRole : colors).slice(0, MAX_MAIN_COLORS);
  return { main, side: colors.filter((color) => !main.includes(color)) };
}

/** Ein Klick auf eine Farbe kopiert ihren Wert. Kurz danach steht dort „Kopiert“. */
function useCopyColor(color: BrandColor) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(color.hex);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }

  const name = color.name || color.hex;
  return {
    name,
    label: copied ? t("knowledge.brand.copied") : color.hex,
    button: {
      type: "button" as const,
      onClick: () => void copy(),
      "aria-label": t("knowledge.brand.copyColorAria", { name, hex: color.hex }),
      title: [
        name,
        color.hex,
        color.rgb && `RGB ${color.rgb}`,
        color.cmyk && `CMYK ${color.cmyk}`,
      ]
        .filter(Boolean)
        .join(" · "),
    },
  };
}

/** The important colours as one wide band. */
export function ColorBand({ colors }: { colors: BrandColor[] }) {
  return (
    <div className="grid grid-cols-2 overflow-hidden rounded-3xl md:flex">
      {colors.map((color) => (
        <BandColor key={color.hex} color={color} />
      ))}
    </div>
  );
}

/** Eine Farbe im breiten Band, mit Name, Rolle und Wert. */
function BandColor({ color }: { color: BrandColor }) {
  const { name, label, button } = useCopyColor(color);
  return (
    <button
      {...button}
      style={{ backgroundColor: color.hex, color: textOn(color.hex) }}
      className="flex h-32 min-w-0 flex-1 flex-col justify-end p-4 text-left hover:opacity-95"
    >
      <span className="w-full truncate text-sm font-semibold">{name}</span>
      {color.role && <span className="w-full truncate text-xs opacity-85">{color.role}</span>}
      <span className="mt-0.5 font-mono text-xs opacity-85">{label}</span>
    </button>
  );
}

/** Gradient and secondary colours as small dots. */
export function SideColors({ colors }: { colors: BrandColor[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2.5 px-2 py-2">
      {colors.map((color) => (
        <li key={color.hex}>
          <SideColor color={color} />
        </li>
      ))}
    </ul>
  );
}

/** Eine Nebenfarbe als kleiner Punkt. */
function SideColor({ color }: { color: BrandColor }) {
  const { name, label, button } = useCopyColor(color);
  return (
    <button {...button} className="flex items-center gap-2 text-xs text-fg-muted hover:text-fg">
      <span
        className="h-6 w-6 rounded-full border border-stroke"
        style={{ backgroundColor: color.hex }}
      />
      {name !== color.hex && <span className="text-fg">{name}</span>}
      <span className="font-mono">{label}</span>
    </button>
  );
}
