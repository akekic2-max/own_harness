"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandColor } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** This fixed role arrives translated by the backend, so both languages count. */
const GRADIENT_ROLES = ["Verlauf", "Gradient"];

// Die erste Farbe ist die wichtigste und bekommt den meisten Platz.
const WIDTHS = [2, 1.3];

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
    copied: copied ? t("knowledge.brand.copied") : null,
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

/** Farben mit eigener Aufgabe teilen sich ein breites Band, Verläufe und andere Farben sind Punkte darunter. */
export function BrandColors({ colors }: { colors: BrandColor[] }) {
  const withRole = colors.filter((color) => color.role && !GRADIENT_ROLES.includes(color.role));
  const main = withRole.length > 0 ? withRole : colors;
  const side = colors.filter((color) => !main.includes(color));
  return (
    <>
      <ul className="grid grid-cols-2 overflow-hidden rounded-3xl md:flex">
        {main.map((color, index) => (
          <li key={index} className="h-28 min-w-0 basis-0 md:h-49" style={{ flexGrow: WIDTHS[index] ?? 1 }}>
            <MainColor color={color} />
          </li>
        ))}
      </ul>
      {side.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2.5">
          {side.map((color, index) => (
            <li key={index}>
              <SideColor color={color} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Eine wichtige Farbe als Feld im Band, unten stehen Name und Rolle. */
function MainColor({ color }: { color: BrandColor }) {
  const { name, copied, button } = useCopyColor(color);
  return (
    <button
      {...button}
      className={`flex h-full w-full flex-col justify-end px-4.5 py-4 text-left focus-visible:-outline-offset-4 ${
        isDark(color.hex) ? "text-white" : "text-[#14161a]"
      }`}
      style={{ backgroundColor: color.hex }}
    >
      <span className="block w-full truncate text-row leading-[1.4] font-bold">{name}</span>
      <span className="block w-full truncate text-sm leading-[1.4]">{copied ?? color.role ?? color.hex}</span>
    </button>
  );
}

/** Eine Nebenfarbe als kleiner Punkt. */
function SideColor({ color }: { color: BrandColor }) {
  const { name, copied, button } = useCopyColor(color);
  return (
    <button {...button} className="flex items-center gap-2 text-sm text-fg-muted hover:text-fg">
      <span
        className="h-6 w-6 rounded-full border border-stroke"
        style={{ backgroundColor: color.hex }}
      />
      {name !== color.hex && <span className="text-fg">{name}</span>}
      <span>{copied ?? color.hex}</span>
    </button>
  );
}

/** Ob weiße Schrift auf der Farbe besser zu lesen ist als dunkle, nach der Formel der WCAG. */
function isDark(hex: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 0.18;
}
