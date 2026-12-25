"use client";

import { useEffect, useState } from "react";
import type { BrandFont } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** The brand's own font, or the font of the app when it is not available. */
export const fontOf = (font?: BrandFont) =>
  font ? { fontFamily: `"${font.family.replace(/["\\]/g, "")}", var(--font-sans)` } : undefined;

/** Whether text in this font really looks different from the browser's replacement. */
async function isAvailable(font: BrandFont): Promise<boolean> {
  const name = `"${font.family.replace(/["\\]/g, "")}"`;
  // Mitgelieferte Schriften lädt der Browser erst bei Bedarf, darum wird hier darauf gewartet.
  await document.fonts.load(`16px ${name}`);
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const width = (fallback: string, own = "") => {
    context.font = `16px ${own}${fallback}`;
    return context.measureText("The quick brown fox jumps").width;
  };
  return ["monospace", "serif"].some(
    (fallback) => Math.abs(width(fallback, `${name}, `) - width(fallback)) > 0.1,
  );
}

/** The brand's fonts: the first one large, the others below it. */
export function BrandFonts({ fonts, className }: { fonts: BrandFont[]; className: string }) {
  const [first, ...others] = fonts;
  return (
    <section className={`flex flex-col justify-between gap-5 ${className}`}>
      <div>
        <p aria-hidden className="mb-4 text-8xl leading-none font-semibold" style={fontOf(first)}>
          Aa
        </p>
        <FontName font={first} />
      </div>
      {others.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          {others.map((font) => (
            <FontName key={font.family} font={font} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Eine Schrift in ihrem eigenen Aussehen. Fehlt sie auf dem Gerät, steht das dabei. */
function FontName({ font }: { font: BrandFont }) {
  const { t } = useT();
  const [available, setAvailable] = useState(true);
  useEffect(() => {
    let active = true;
    isAvailable(font).then(
      (result) => active && setAvailable(result),
      () => active && setAvailable(false),
    );
    return () => {
      active = false;
    };
  }, [font]);

  return (
    <div className="min-w-0">
      <p
        className="truncate text-lg leading-tight"
        style={fontOf(font)}
        title={[font.family, ...font.weights].join(" · ")}
      >
        {font.family}
      </p>
      {font.role && <p className="text-xs text-fg-muted">{font.role}</p>}
      {!available && (
        <p className="mt-1 text-xs text-fg-subtle">{t("knowledge.brand.fontFallback")}</p>
      )}
    </div>
  );
}
