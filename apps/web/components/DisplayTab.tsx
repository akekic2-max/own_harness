"use client";

import { useT } from "@/lib/i18n";
import { usePreferences, type Preferences } from "@/lib/preferences";
import { ActionRow } from "./ActionRow";
import { ThemeChoice } from "./ThemeChoice";

/** Design, Schriftgröße, Breite, Sendetaste, Sprache und die Tour. Das gilt nur in diesem Browser. */
export function DisplayTab({ onStartTour }: { onStartTour: () => void }) {
  const { t } = useT();
  const { prefs, update } = usePreferences();
  return (
    <>
      <ThemeChoice theme={prefs.theme} onChange={(theme) => update({ theme })} />
      <Choice
        label={t("common.settings.fontSize")}
        value={prefs.fontSize}
        options={[
          ["small", t("common.settings.fontSize.small")],
          ["normal", t("common.settings.fontSize.normal")],
          ["large", t("common.settings.fontSize.large")],
        ]}
        sample={{ small: "0.875rem", large: "1.1875rem" }}
        onChange={(fontSize) => update({ fontSize })}
      />
      <Choice
        label={t("common.settings.width")}
        value={prefs.width}
        options={[
          ["normal", t("common.settings.width.normal")],
          ["wide", t("common.settings.width.wide")],
        ]}
        onChange={(width) => update({ width })}
      />
      <Choice
        label={t("common.settings.sendKey")}
        value={prefs.sendKey}
        options={[
          ["enter", t("common.settings.sendKey.enter")],
          ["ctrl-enter", t("common.settings.sendKey.ctrlEnter")],
        ]}
        onChange={(sendKey) => update({ sendKey })}
      />
      <Choice
        label={t("common.settings.language")}
        hint={t("common.settings.language.hint")}
        value={prefs.language}
        options={[
          ["de", t("common.settings.language.de")],
          ["en", t("common.settings.language.en")],
        ]}
        onChange={(language) => update({ language })}
      />
      {/* Die Tour zeigt die Bereiche vom Computer, die es auf dem Handy nicht gibt. */}
      <ActionRow title={t("tour.restart.title")} className="min-h-20! max-md:hidden">
        <button type="button" className="btn-secondary" onClick={onStartTour}>
          {t("tour.restart")}
        </button>
      </ActionRow>
    </>
  );
}

type ChoiceValue = Preferences["fontSize" | "width" | "sendKey" | "language"];

/** Auswahl mit wenigen festen Möglichkeiten nebeneinander. */
function Choice<V extends ChoiceValue>(props: {
  label: string;
  hint?: string;
  value: V;
  options: [V, string][];
  /** Schriftgröße je Möglichkeit, damit man sie schon vorher sieht. */
  sample?: Partial<Record<V, string>>;
  onChange: (value: V) => void;
}) {
  return (
    <ActionRow title={props.label} text={props.hint} className="min-h-20!">
      <div className="flex rounded-full bg-card p-1">
        {props.options.map(([value, text]) => (
          <button
            key={value}
            type="button"
            onClick={() => props.onChange(value)}
            aria-pressed={props.value === value}
            style={props.sample && { fontSize: props.sample[value] }}
            className="h-9 rounded-full px-4.25 text-base font-medium aria-pressed:bg-raised aria-pressed:font-semibold dark:aria-pressed:bg-active"
          >
            {text}
          </button>
        ))}
      </div>
    </ActionRow>
  );
}
