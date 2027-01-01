"use client";

import type { ReactNode } from "react";
import type { BrandChanges, BrandProfile, BrandTone, BrandValues } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BrandSection } from "./BrandSection";
import { BrandColors } from "./BrandColors";
import { BrandFonts } from "./BrandFonts";
import { ColorFields, ExampleFields, FontFields, LineFields, TextField } from "./BrandFields";
import { twoColumns } from "../ui";
import { ExpandableText } from "./shared";

const NO_TONE: BrandTone = { summary: "", traits: [], do: [], dont: [], examples: [] };

/** The values of a profile in the shape in which they are edited and saved. */
function valuesOf(profile: BrandProfile): BrandValues {
  const tone = profile.tone ?? NO_TONE;
  return {
    brand_name: profile.brand_name ?? "",
    description: profile.description ?? "",
    brief: profile.brief ?? "",
    audience: profile.audience ?? "",
    positioning: profile.positioning ?? "",
    notes: profile.notes,
    // Ohne Namen steht dort der Farbwert. Im Formular ist das Feld dann leer statt doppelt.
    colors: profile.colors.map(({ hex, name, role }) => ({ hex, name: name === hex ? "" : name, role })),
    fonts: profile.fonts.map(({ family, role }) => ({ family, role })),
    tone_summary: tone.summary,
    traits: tone.traits,
    do: tone.do,
    dont: tone.dont,
    examples: tone.examples,
  };
}

/**
 * Die Marke auf einer Seite: zuerst wie sie aussieht und klingt, dann der Rest. Jeder Teil wird an Ort und Stelle
 * geändert. Teile ohne Inhalt stehen als Knöpfe am Ende.
 */
export function BrandSheet({
  profile,
  canEdit,
  onEdit,
}: {
  profile: BrandProfile;
  canEdit: boolean;
  onEdit: (changes: BrandChanges) => Promise<void>;
}) {
  const { t } = useT();
  const values = valuesOf(profile);
  const shared = { values, edited: profile.edited, canEdit, onEdit };
  const section = (filled: unknown, node: ReactNode) => ({ filled: Boolean(filled), node });
  const text = (field: TextKey, title: string, quiet = false) =>
    section(values[field], <TextSection key={field} {...shared} title={title} field={field} quiet={quiet} />);
  const rules = (field: "do" | "dont", title: string) =>
    section(values[field].length, <RulesSection key={field} {...shared} title={title} field={field} />);

  const colors = section(
    profile.colors.length,
    <BrandSection
      key="colors"
      {...shared}
      title={t("knowledge.brand.colors")}
      hideTitle
      fields={["colors"]}
      form={(draft, set) => (
        <ColorFields colors={draft.colors} onChange={(colors) => set({ colors })} />
      )}
    >
      {profile.colors.length > 0 && <BrandColors colors={profile.colors} />}
    </BrandSection>,
  );
  const tone = section(
    values.tone_summary || values.traits.length,
    <BrandSection
      key="tone"
      {...shared}
      title={t("knowledge.brand.tone")}
      quiet
      fields={["tone_summary", "traits"]}
      form={(draft, set) => (
        <>
          <TextField
            label={t("knowledge.brand.toneSummary")}
            value={draft.tone_summary}
            onChange={(tone_summary) => set({ tone_summary })}
          />
          <LineFields
            label={t("knowledge.brand.traitsField")}
            lines={draft.traits}
            onChange={(traits) => set({ traits })}
          />
        </>
      )}
    >
      {(values.tone_summary || values.traits.length > 0) && (
        <Tone summary={values.tone_summary} traits={values.traits} />
      )}
    </BrandSection>,
  );
  const fonts = section(
    profile.fonts.length,
    <BrandSection
      key="fonts"
      {...shared}
      title={t("knowledge.brand.fonts")}
      quiet
      fields={["fonts"]}
      form={(draft, set) => <FontFields fonts={draft.fonts} onChange={(fonts) => set({ fonts })} />}
    >
      {profile.fonts.length > 0 && <BrandFonts fonts={profile.fonts} />}
    </BrandSection>,
  );
  const examples = section(
    values.examples.length,
    <BrandSection
      key="examples"
      {...shared}
      title={t(values.examples.length === 1 ? "knowledge.brand.example" : "knowledge.brand.examples")}
      fields={["examples"]}
      form={(draft, set) => (
        <ExampleFields examples={draft.examples} onChange={(examples) => set({ examples })} />
      )}
    >
      {values.examples.length > 0 && <Examples examples={values.examples} />}
    </BrandSection>,
  );
  const name = section(
    values.brand_name || values.description,
    <BrandSection
      key="name"
      {...shared}
      title={t("knowledge.brand.nameField")}
      fields={["brand_name", "description"]}
      form={(draft, set) => (
        <>
          <TextField
            label={t("knowledge.brand.nameField")}
            value={draft.brand_name}
            maxLength={80}
            onChange={(brand_name) => set({ brand_name })}
          />
          <TextField
            label={t("knowledge.brand.descriptionField")}
            value={draft.description}
            onChange={(description) => set({ description })}
          />
        </>
      )}
    >
      {(values.brand_name || values.description) && (
        <LongText text={[values.brand_name, values.description].filter(Boolean).join("\n")} />
      )}
    </BrandSection>,
  );

  // Jede Zeile hat eine linke und eine rechte Spalte. Leere Abschnitte fallen heraus, die anderen rücken nach.
  const rows = [
    [[tone, text("audience", t("knowledge.brand.audience"), true)], [fonts]],
    [[rules("do", t("knowledge.brand.do"))], [examples]],
    [[rules("dont", t("knowledge.brand.dont"))], [name]],
    [
      [text("brief", t("knowledge.brand.briefing"))],
      [
        text("positioning", t("knowledge.brand.positioning")),
        text("notes", t("knowledge.brand.moreNotes")),
      ],
    ],
  ];
  const missing = [colors, ...rows.flat(2)].filter((part) => !part.filled);
  return (
    <div className="space-y-5">
      {colors.filled && colors.node}
      {rows
        .map((columns) =>
          columns.map((parts) => parts.filter((part) => part.filled)).filter((parts) => parts.length > 0),
        )
        .filter((columns) => columns.length > 0)
        .map((columns, index) => (
          <div key={index} className={`${twoColumns} gap-y-5 first-of-type:pt-2`}>
            {columns.map((parts, side) => (
              <div key={side} className="min-w-0 space-y-5">
                {parts.map((part) => part.node)}
              </div>
            ))}
          </div>
        ))}
      {canEdit && missing.length > 0 && (
        <div className="-mx-3 flex flex-wrap gap-1">{missing.map((part) => part.node)}</div>
      )}
    </div>
  );
}

/** Kurze Sätze stehen groß da, ein langer Text bleibt in Lesegröße. */
function Tone({ summary, traits }: { summary: string; traits: string[] }) {
  const words = traits.join(", ");
  const main = summary || words;
  return (
    <>
      <LongText
        text={main}
        className={`mt-1 ${main.length <= 140 ? "text-[1.875rem] leading-[1.18] font-semibold" : "text-row leading-[1.5]"}`}
      />
      {summary && words && <p className="mt-2 text-row text-fg-muted">{words}</p>}
    </>
  );
}

type Shared = {
  values: BrandValues;
  edited: BrandProfile["edited"];
  canEdit: boolean;
  onEdit: (changes: BrandChanges) => Promise<void>;
  title: string;
};

type TextKey = "audience" | "brief" | "positioning" | "notes";

/** Ein Abschnitt, der nur aus einem Text besteht. */
function TextSection({
  field,
  quiet,
  ...shared
}: Shared & { field: TextKey; quiet: boolean }) {
  const text = shared.values[field];
  return (
    <BrandSection
      {...shared}
      quiet={quiet}
      fields={[field]}
      form={(draft, set) => (
        <TextField label={shared.title} hideLabel value={draft[field]} onChange={(value) => set({ [field]: value })} />
      )}
    >
      {text && <LongText text={text} className="mt-1 text-row leading-[1.4]" />}
    </BrandSection>
  );
}

/** Die Liste „So schreiben wir“ oder „Das vermeiden wir“. */
function RulesSection({ field, ...shared }: Shared & { field: "do" | "dont" }) {
  const rules = shared.values[field];
  return (
    <BrandSection
      {...shared}
      fields={[field]}
      form={(draft, set) => (
        <LineFields label={shared.title} hideLabel lines={draft[field]} onChange={(lines) => set({ [field]: lines })} />
      )}
    >
      {rules.length > 0 && (
        <ul className="text-row leading-[1.7]">
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      )}
    </BrandSection>
  );
}

function LongText({ text, className = "text-row leading-[1.4]" }: { text: string; className?: string }) {
  return (
    <ExpandableText text={text} className={`whitespace-pre-line ${className}`} clampClass="line-clamp-6" />
  );
}

/** Beispiele zeigen den Ton schneller als jede Regel: oben der alte Satz, darunter der bessere. */
function Examples({ examples }: { examples: BrandValues["examples"] }) {
  const { t } = useT();
  return (
    <div className="space-y-3 text-row leading-[1.5]">
      {examples.map((example) => (
        <div key={example.bad}>
          <p>
            <span className="text-fg-muted">{t("knowledge.brand.instead")}</span> {t("knowledge.brand.quote", { text: example.bad })}
          </p>
          <p>
            <span className="text-fg-muted">{t("knowledge.brand.better")}</span>{" "}
            <strong className="font-bold">{t("knowledge.brand.quote", { text: example.good })}</strong>
          </p>
        </div>
      ))}
    </div>
  );
}
