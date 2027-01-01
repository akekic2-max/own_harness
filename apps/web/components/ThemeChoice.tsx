"use client";

import type { Preferences } from "@/lib/preferences";
import { useT } from "@/lib/i18n";

type Theme = Preferences["theme"];

// Zum Bild „Wie System“ gehören beide: links hell, rechts dunkel.
const LOOKS: Record<Theme, ("light" | "dark")[]> = {
  light: ["light"],
  dark: ["dark"],
  system: ["light", "dark"],
};

/** Auswahl zwischen hell und dunkel. Jede Möglichkeit zeigt ein kleines Bild der App. */
export function ThemeChoice(props: { theme: Theme; onChange: (theme: Theme) => void }) {
  const { t } = useT();
  return (
    <fieldset>
      <legend className="mb-3 text-xl font-semibold">{t("common.settings.theme")}</legend>
      <div className="grid max-w-2xl grid-cols-3 gap-3">
        {(["light", "dark", "system"] as const).map((theme) => (
          <button
            key={theme}
            type="button"
            onClick={() => props.onChange(theme)}
            aria-pressed={props.theme === theme}
            className="group text-sm font-semibold"
          >
            <span
              aria-hidden
              className="flex h-24 overflow-hidden rounded-xl ring-1 ring-stroke group-hover:ring-stroke-strong group-aria-pressed:ring-2 group-aria-pressed:ring-fg sm:h-30"
            >
              {LOOKS[theme].map((look) => (
                <MiniApp key={look} look={look} />
              ))}
            </span>
            <span className="mt-2 block">{t(`common.settings.theme.${theme}`)}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// Dieselben Farben wie in globals.css. Sie stehen hier fest, weil das Bild unabhängig vom gewählten Design ist.
const COLORS = {
  light: { chrome: "#e9ecf1", pane: "#ffffff", line: "#cfd4de", own: "#14161a" },
  dark: { chrome: "#14161a", pane: "#1e2126", line: "#3d434d", own: "#434a57" },
};

/** Die App ganz klein: links die Spalte, daneben ein Chat. */
function MiniApp({ look }: { look: "light" | "dark" }) {
  const { chrome, pane, line, own } = COLORS[look];
  return (
    <span style={{ backgroundColor: chrome }} className="flex min-w-0 flex-1 gap-1.5 p-2">
      <span className="flex w-1/4 flex-col gap-1.5 pt-1">
        {[1, 2, 3].map((row) => (
          <span key={row} style={{ backgroundColor: line }} className="h-1.5 rounded-full" />
        ))}
      </span>
      <span style={{ backgroundColor: pane }} className="flex flex-1 flex-col justify-end gap-1.5 rounded-lg p-2">
        <span style={{ backgroundColor: own }} className="h-2.5 w-3/5 self-end rounded-full" />
        <span style={{ backgroundColor: line }} className="h-2.5 w-3/5 rounded-full" />
      </span>
    </span>
  );
}
