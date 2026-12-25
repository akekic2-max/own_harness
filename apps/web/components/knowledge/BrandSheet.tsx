"use client";

import type { BrandChanges, BrandProfile, BrandTone, BrandValues } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { BrandSection } from "./BrandSection";
import { BrandColors } from "./BrandColors";
import { BrandFonts } from "./BrandFonts";
import { ColorFields, ExampleFields, FontFields, LineFields, TextField } from "./BrandFields";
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

/** The brand on one calm page. Every part is read as text and changed in place. */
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
  return (
    <div className="stagger space-y-10">
      <BrandSection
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
        plainTitle={
          <h2 className="text-2xl leading-tight font-semibold wrap-anywhere">
            {values.brand_name || t("knowledge.brand.profile")}
          </h2>
        }
      >
        {values.description && (
          <p className="max-w-[42rem] text-lg leading-snug text-balance text-fg-muted">
            {values.description}
          </p>
        )}
      </BrandSection>

      {/* Wie die Marke klingt und für wen: Das brauchen die Bots bei jedem Text. */}
      <div className="tint-card grid gap-x-10 gap-y-8 rounded-3xl px-5 py-6 sm:px-7 md:grid-cols-2">
        <BrandSection
          {...shared}
          title={t("knowledge.brand.tone")}
          fields={["traits", "tone_summary"]}
          form={(draft, set) => (
            <>
              <LineFields
                label={t("knowledge.brand.traitsField")}
                lines={draft.traits}
                onChange={(traits) => set({ traits })}
              />
              <TextField
                label={t("knowledge.brand.toneSummary")}
                value={draft.tone_summary}
                onChange={(tone_summary) => set({ tone_summary })}
              />
            </>
          )}
        >
          {values.traits.length > 0 && (
            <p className="text-lg leading-snug font-semibold">{values.traits.join(", ")}</p>
          )}
          {values.tone_summary && (
            <LongText text={values.tone_summary} className="mt-2 text-fg-muted" />
          )}
        </BrandSection>
        <TextSection {...shared} title={t("knowledge.brand.audience")} field="audience" />
      </div>

      <BrandSection
        {...shared}
        title={t("knowledge.brand.colors")}
        fields={["colors"]}
        form={(draft, set) => (
          <ColorFields colors={draft.colors} onChange={(colors) => set({ colors })} />
        )}
      >
        {profile.colors.length > 0 && <BrandColors colors={profile.colors} />}
      </BrandSection>

      <BrandSection
        {...shared}
        title={t("knowledge.brand.fonts")}
        fields={["fonts"]}
        form={(draft, set) => <FontFields fonts={draft.fonts} onChange={(fonts) => set({ fonts })} />}
      >
        {profile.fonts.length > 0 && <BrandFonts fonts={profile.fonts} />}
      </BrandSection>

      <div className="grid gap-x-12 gap-y-10 md:grid-cols-2">
        <RulesSection {...shared} title={t("knowledge.brand.do")} field="do" />
        <RulesSection {...shared} title={t("knowledge.brand.dont")} field="dont" />
      </div>

      <BrandSection
        {...shared}
        title={t("knowledge.brand.examples")}
        fields={["examples"]}
        form={(draft, set) => (
          <ExampleFields examples={draft.examples} onChange={(examples) => set({ examples })} />
        )}
      >
        {values.examples.length > 0 && <Examples examples={values.examples} />}
      </BrandSection>

      <TextSection {...shared} title={t("knowledge.brand.briefing")} field="brief" />
      <TextSection {...shared} title={t("knowledge.brand.positioning")} field="positioning" />
      <TextSection {...shared} title={t("knowledge.brand.moreNotes")} field="notes" />
    </div>
  );
}

type Shared = {
  values: BrandValues;
  edited: BrandProfile["edited"];
  canEdit: boolean;
  onEdit: (changes: BrandChanges) => Promise<void>;
  title: string;
};

/** Ein Abschnitt, der nur aus einem Text besteht. */
function TextSection({
  field,
  ...shared
}: Shared & { field: "audience" | "brief" | "positioning" | "notes" }) {
  const text = shared.values[field];
  return (
    <BrandSection
      {...shared}
      fields={[field]}
      form={(draft, set) => (
        <TextField label={shared.title} hideLabel value={draft[field]} onChange={(value) => set({ [field]: value })} />
      )}
    >
      {text && <LongText text={text} />}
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
        <ul className="list-disc space-y-1.5 pl-5 leading-relaxed marker:text-fg-subtle">
          {rules.map((rule) => (
            <li key={rule} className="pl-1">
              {rule}
            </li>
          ))}
        </ul>
      )}
    </BrandSection>
  );
}

function LongText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <ExpandableText
      text={text}
      className={`max-w-[46rem] leading-relaxed whitespace-pre-line ${className}`}
      clampClass="line-clamp-5"
    />
  );
}

/** Beispiele zeigen den Ton schneller als jede Regel: links der alte Satz, rechts der bessere. */
function Examples({ examples }: { examples: BrandValues["examples"] }) {
  const { t } = useT();
  return (
    <div className="divide-y divide-stroke">
      {examples.map((example) => (
        <div
          key={example.bad}
          className="grid gap-x-12 gap-y-3 py-4 leading-relaxed first:pt-0 last:pb-0 md:grid-cols-2"
        >
          <p className="text-fg-muted">
            <span className="block text-sm text-fg-subtle">{t("knowledge.brand.instead")}</span>
            {example.bad}
          </p>
          <p>
            <span className="block text-sm text-fg-subtle">{t("knowledge.brand.better")}</span>
            {example.good}
          </p>
        </div>
      ))}
    </div>
  );
}
