import type { ReactNode } from "react";
import type { GoalDraft, ModelChoice, Provider } from "@/lib/api";
import { BOT_COLORS, type Figure } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { EffortSelect } from "../EffortSelect";
import { FigurePicker } from "../FigurePicker";
import { ModelSelect } from "../ModelSelect";
import { tint } from "../ui";
import { GoalDrafts } from "./GoalDrafts";
import { InstructionsDraft } from "./InstructionsDraft";
import { StepHead } from "./StepHead";

/** Alles, was den neuen Bot ausmacht. */
export type BotDraft = {
  name: string;
  tagline: string;
  color: string;
  figure: Figure;
  instructions: string;
  goals: GoalDraft[];
  model: ModelChoice;
};

const headInput =
  "block w-full rounded-xl border border-transparent bg-transparent px-3 text-center focus-field";

/** Schritt 3: der fertige Entwurf. Jeder Teil lässt sich an Ort und Stelle ändern. */
export function ReviewStep({
  picture,
  bot,
  providers,
  busy,
  error,
  onChange,
  onCreate,
  onRedraft,
}: {
  picture: ReactNode;
  bot: BotDraft;
  providers: Provider[];
  busy: "draft" | "create" | null;
  error: string | null;
  onChange: (patch: Partial<BotDraft>) => void;
  onCreate: () => void;
  onRedraft: () => void;
}) {
  const { t } = useT();
  const model = {
    value: bot.model,
    providers,
    onChange: (choice: ModelChoice) => onChange({ model: choice }),
    variant: "field",
    placement: "down",
  } as const;
  // Ab hier trägt die Seite die Farbe des Bots, der Hintergrund bleibt der des Fensters.
  const tinted = { ...tint(bot.color), backgroundColor: "transparent" };

  return (
    <>
      <div style={tinted} className="tinted">
        <StepHead step={3} picture={picture}>
          <input
            value={bot.name}
            onChange={(event) => onChange({ name: event.target.value })}
            maxLength={60}
            aria-label={t("agent.common.name")}
            className={`${headInput} mt-0.5 py-0.5 text-3xl leading-tight font-semibold`}
          />
          {/* Ein mehrzeiliges Feld, weil der Satz auf dem Handy nicht in eine Zeile passt. */}
          <textarea
            value={bot.tagline}
            onChange={(event) => onChange({ tagline: event.target.value.replace(/\n/g, " ") })}
            rows={1}
            maxLength={60}
            aria-label={t("agent.new.tagline")}
            className={`${headInput} field-sizing-content resize-none py-1 text-base text-balance text-fg-muted`}
          />
          <p className="mt-1 text-xs text-fg-subtle">{t("agent.new.editHint")}</p>
        </StepHead>

        <div className="mt-8 space-y-10">
          <section className="tint-card space-y-6 rounded-3xl px-5 py-6 sm:px-7">
            <FigurePicker
              figure={bot.figure}
              color={bot.color}
              onChange={(figure) => onChange({ figure })}
            />
            <ColorPicker color={bot.color} onChange={(color) => onChange({ color })} />
          </section>
          <GoalDrafts goals={bot.goals} onChange={(goals) => onChange({ goals })} />
          <InstructionsDraft
            value={bot.instructions}
            onChange={(instructions) => onChange({ instructions })}
          />
          <section className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t("agent.common.model")}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <ModelSelect {...model} label={t("agent.common.model")} />
              <EffortSelect {...model} />
            </div>
          </section>
        </div>
      </div>

      {/* Die Leiste bleibt unten stehen, damit man nicht erst ans Ende scrollen muss. Fehler stehen
          hier, weil man sie weiter oben nicht sehen würde. */}
      <div className="sticky bottom-0 z-10 mt-10 -mb-16 border-t border-stroke bg-pane py-4">
        <div style={tinted} className="tinted flex flex-wrap items-center gap-2">
          <button type="button" onClick={onCreate} disabled={busy !== null} className="btn-primary">
            {busy === "create" ? t("agent.new.creating") : t("agent.new.create")}
          </button>
          <button
            type="button"
            onClick={onRedraft}
            disabled={busy !== null}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg"
          >
            {busy === "draft" ? t("agent.new.drafting") : t("agent.new.redraft")}
          </button>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

/** Farbe des Bots als Reihe von Punkten. */
function ColorPicker({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t("agent.new.color")}>
      <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.new.color")}</span>
      <div className="mt-3 flex flex-wrap gap-x-2.5 gap-y-3 sm:gap-x-3.5">
        {BOT_COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => onChange(swatch)}
            aria-label={t("agent.new.colorAria", { color: swatch })}
            aria-pressed={color === swatch}
            style={{ backgroundColor: swatch }}
            className="h-6 w-6 rounded-full outline-offset-3 outline-(--ink) aria-pressed:outline-2 sm:h-7 sm:w-7"
          />
        ))}
      </div>
    </div>
  );
}
