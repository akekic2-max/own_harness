"use client";

import type { Figure } from "@/lib/creature";
import type { Preferences } from "@/lib/preferences";
import { useT } from "@/lib/i18n";
import { Creature } from "./Creature";
import { settingsHeading } from "./ui";

type Theme = Preferences["theme"];

/** Auswahl zwischen hell und dunkel. Jede Möglichkeit zeigt ein kleines Bild der App. */
export function ThemeChoice(props: { theme: Theme; onChange: (theme: Theme) => void }) {
  const { t } = useT();
  return (
    <fieldset className="mb-5.5">
      <legend className={`mb-2.5 ${settingsHeading}`}>{t("common.settings.theme")}</legend>
      <div className="grid grid-cols-3 gap-3 p-px md:gap-4.5">
        {(["light", "dark", "system"] as const).map((theme) => (
          <button
            key={theme}
            type="button"
            onClick={() => props.onChange(theme)}
            aria-pressed={props.theme === theme}
            className="group min-w-0 font-medium aria-pressed:font-semibold md:text-md"
          >
            <span
              aria-hidden
              className="relative block rounded-[1.375rem] p-1 ring-1 ring-active group-hover:ring-stroke-strong group-aria-pressed:ring-3 group-aria-pressed:ring-fg"
            >
              <MiniApp look={theme === "dark" ? "dark" : "light"} />
              {/* „Wie System“ zeigt beide: Über dem hellen Bild liegt rechts ein schräges Stück vom dunklen. */}
              {theme === "system" && (
                <span className="absolute inset-1 [clip-path:polygon(55%_0,100%_0,100%_100%,35%_100%)]">
                  <MiniApp look="dark" />
                </span>
              )}
            </span>
            <span className="mt-2.25 block">{t(`common.settings.theme.${theme}`)}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

// Die Farben stehen hier fest, weil das Bild unabhängig vom gewählten Design ist.
const COLORS = {
  light: { chrome: "#e9ecf1", pane: "#ffffff", text: "#14161a" },
  dark: { chrome: "#15171b", pane: "#24272d", text: "#eef0f4" },
};

const BOTS: { figure: Figure; color: string }[] = [
  { figure: { shape: "mountain", face: "happy" }, color: "#2563eb" },
  { figure: { shape: "egg", face: "beaming" }, color: "#d97706" },
  { figure: { shape: "cushion", face: "friendly" }, color: "#16a34a" },
];

/** Die App ganz klein: links drei Bots, daneben ein Chat. */
function MiniApp({ look }: { look: "light" | "dark" }) {
  const { chrome, pane, text } = COLORS[look];
  const quiet = { backgroundColor: text, opacity: 1 / 3 };
  return (
    <span
      style={{ backgroundColor: chrome }}
      className="flex h-24 gap-2 overflow-hidden rounded-[1.125rem] pt-2.5 pl-2.5 md:h-32"
    >
      <span className="flex w-6.5 shrink-0 flex-col gap-1.5 md:w-13.5">
        {BOTS.map((bot) => (
          <Creature key={bot.color} {...bot} className="size-5 md:size-6.5" />
        ))}
      </span>
      <span
        style={{ backgroundColor: pane }}
        className="flex min-w-0 flex-1 flex-col gap-2 rounded-tl-xl p-2 *:h-3 *:rounded-full md:p-3 md:*:h-4"
      >
        <span style={{ backgroundColor: text }} className="ml-[30%] w-3/5" />
        <span style={quiet} className="w-[55%]" />
        <span style={quiet} className="w-2/5" />
      </span>
    </span>
  );
}
