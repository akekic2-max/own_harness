import type { ReactNode } from "react";
import type { ModelChoice, Provider } from "@/lib/api";
import { BOT_COLORS, type Figure } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { EffortSelect } from "../EffortSelect";
import { FigurePicker } from "../FigurePicker";
import { ModelSelect } from "../ModelSelect";
import { InstructionsDraft } from "./InstructionsDraft";
import { formField, formLabel } from "../ui";
import { StepHead } from "./StepHead";

/** Alles, was den neuen Bot ausmacht. */
export type BotDraft = {
  name: string;
  tagline: string;
  color: string;
  figure: Figure;
  instructions: string;
  model: ModelChoice;
};

/** Schritt 3: der fertige Entwurf. Jeder Teil lässt sich an Ort und Stelle ändern. */
export function ReviewStep({
  picture,
  bot,
  providers,
  busy,
  error,
  onChange,
  onBack,
  onCreate,
  onRedraft,
}: {
  picture: ReactNode;
  bot: BotDraft;
  providers: Provider[];
  busy: "draft" | "create" | null;
  error: string | null;
  onChange: (patch: Partial<BotDraft>) => void;
  onBack: () => void;
  onCreate: () => void;
  onRedraft: () => void;
}) {
  const { t } = useT();
  const model = {
    value: bot.model,
    providers,
    onChange: (choice: ModelChoice) => onChange({ model: choice }),
    variant: "field",
    placement: "up",
  } as const;

  return (
    <>
      <div className="mb-6.5">
        <StepHead step={3} picture={picture}>
          <h1 className="text-3xl font-bold">{t("agent.new.fits", { name: bot.name || t("agent.new.title") })}</h1>
        </StepHead>
      </div>
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <label>
          <span className={formLabel}>{t("agent.common.name")}</span>
          <input
            value={bot.name}
            onChange={(event) => onChange({ name: event.target.value })}
            maxLength={60}
            className={formField}
          />
        </label>
        <label>
          <span className={formLabel}>{t("agent.new.tagline")}</span>
          <input
            value={bot.tagline}
            onChange={(event) => onChange({ tagline: event.target.value })}
            maxLength={60}
            className={formField}
          />
        </label>
      </div>
      <div className="mb-5">
        <FigurePicker figure={bot.figure} color={bot.color} onChange={(figure) => onChange({ figure })} />
      </div>
      <ColorPicker color={bot.color} onChange={(color) => onChange({ color })} />
      <InstructionsDraft
        value={bot.instructions}
        onChange={(instructions) => onChange({ instructions })}
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{t("agent.common.model")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <ModelSelect {...model} label={t("agent.common.model")} />
          <EffortSelect {...model} />
        </div>
      </div>

      {/* Die Leiste bleibt unten stehen, damit man nicht erst ans Ende scrollen muss. Fehler stehen
          hier, weil man sie weiter oben nicht sehen würde. */}
      <div className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-3 bg-pane pt-5 max-md:pb-4 md:-mb-6 md:pb-6">
        <button
          type="button"
          onClick={onBack}
          disabled={busy !== null}
          className="btn-secondary btn-large mr-auto"
        >
          {t("agent.new.back")}
        </button>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button type="button" onClick={onRedraft} disabled={busy !== null} className="btn-quiet">
          {busy === "draft" ? t("agent.new.drafting") : t("agent.new.redraft")}
        </button>
        <button
          type="button"
          onClick={onCreate}
          disabled={busy !== null}
          className="btn-primary btn-large"
        >
          {busy === "create" ? t("agent.new.creating") : t("agent.new.create")}
        </button>
      </div>
    </>
  );
}

/** Farbe des Bots als Reihe von Punkten. */
function ColorPicker({ color, onChange }: { color: string; onChange: (color: string) => void }) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t("agent.new.color")} className="mb-5">
      <span className={formLabel}>{t("agent.new.color")}</span>
      <div className="flex flex-wrap gap-1 sm:gap-2.5">
        {BOT_COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => onChange(swatch)}
            aria-label={t("agent.new.colorAria", { color: swatch })}
            aria-pressed={color === swatch}
            className="rounded-full p-1.5 hover:bg-hover aria-pressed:shadow-[inset_0_0_0_2px_var(--fg)]"
          >
            <span style={{ backgroundColor: swatch }} className="block size-7 rounded-full sm:size-9.5" />
          </button>
        ))}
      </div>
    </div>
  );
}
