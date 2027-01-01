"use client";

import { useEffect, useState } from "react";
import type { BrandFont } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** The brand's own font, or the font of the app when it is not available. */
const fontOf = (font: BrandFont) => ({
  fontFamily: `"${font.family.replace(/["\\]/g, "")}", var(--font-sans)`,
});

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

/** The brand's fonts side by side, each name written in its own font. */
export function BrandFonts({ fonts }: { fonts: BrandFont[] }) {
  return (
    <ul className="flex flex-wrap gap-x-11 gap-y-4">
      {fonts.map((font, index) => (
        <li key={index} className="max-w-full">
          <FontName font={font} main={index === 0} />
        </li>
      ))}
    </ul>
  );
}

/** Eine Schrift in ihrem eigenen Aussehen. Fehlt sie auf dem Gerät, steht das dabei. */
function FontName({ font, main }: { font: BrandFont; main: boolean }) {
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
        className={`truncate leading-[3.15rem] ${main ? "text-[2.625rem] font-bold" : "text-[2.375rem]"}`}
        style={fontOf(font)}
        title={[font.family, ...font.weights].join(" · ")}
      >
        {font.family}
      </p>
      {font.role && <p className="text-fg-muted">{font.role}</p>}
      {!available && (
        <p className="mt-1 text-xs text-fg-subtle">{t("knowledge.brand.fontFallback")}</p>
      )}
    </div>
  );
}
