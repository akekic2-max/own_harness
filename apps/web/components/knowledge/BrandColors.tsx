"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandColor } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** This fixed role arrives translated by the backend, so both languages count. */
const GRADIENT_ROLES = ["Verlauf", "Gradient"];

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

/** Colours with a role of their own are shown large, gradient and other colours small below. */
export function BrandColors({ colors }: { colors: BrandColor[] }) {
  const withRole = colors.filter((color) => color.role && !GRADIENT_ROLES.includes(color.role));
  const main = withRole.length > 0 ? withRole : colors;
  const side = colors.filter((color) => !main.includes(color));
  return (
    <>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
        {main.map((color, index) => (
          <li key={index}>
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

/** Eine wichtige Farbe als Fläche, darunter Name, Rolle und Wert. */
function MainColor({ color }: { color: BrandColor }) {
  const { name, label, button } = useCopyColor(color);
  return (
    <button {...button} className="group block w-full text-left">
      <span
        className="block h-16 rounded-2xl border border-stroke group-hover:opacity-90"
        style={{ backgroundColor: color.hex }}
      />
      <span className="mt-2 block truncate text-sm font-semibold">{name}</span>
      {color.role && <span className="block truncate text-xs text-fg-muted">{color.role}</span>}
      <span className="block font-mono text-xs text-fg-subtle">{label}</span>
    </button>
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
