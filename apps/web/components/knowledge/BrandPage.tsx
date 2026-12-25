"use client";

import type { BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import {
  FontCard,
  GuidelineCard,
  HeaderCard,
  SwatchCard,
  ToneCards,
  hasToneContent,
} from "./BrandCards";
import { ErrorCard, ExpandableText, primaryButton } from "./shared";

type Props = {
  profile: BrandProfile | null;
  error: string | null;
  documentCount: number;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  onRetry: () => void;
  onUploadDocument: () => void;
};

/** Everything the documents say about the brand, on one page. */
export function BrandPage({ profile, error, onRetry, onUploadDocument, ...header }: Props) {
  const { t } = useT();
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>{t("knowledge.brand.loadError", { error })}</ErrorCard>
    );
  }
  if (!profile) return <BrandSkeleton />;

  const doRules = profile.tone?.do ?? [];
  const dontRules = profile.tone?.dont ?? [];
  const hasGuidelines = doRules.length + dontRules.length > 0;
  const hasTone = hasToneContent(profile);
  const notes = profile.notes.trim();
  const isEmpty =
    !profile.brand_name &&
    !profile.description &&
    !profile.brief &&
    profile.colors.length === 0 &&
    profile.fonts.length === 0 &&
    !hasTone &&
    !hasGuidelines &&
    !notes;

  return (
    <div className="space-y-8">
      <HeaderCard profile={profile} {...header} />

      {/* Ohne Inhalt hilft nur ein Dokument, leere Abschnitte würden davon ablenken. */}
      {isEmpty ? (
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-sm text-fg-muted">{t("knowledge.brand.empty")}</p>
          <button type="button" onClick={onUploadDocument} className={`${primaryButton} mt-3`}>
            {t("knowledge.brand.uploadDocument")}
          </button>
        </div>
      ) : (
        <>
          {profile.brief && (
            <Section title={t("knowledge.brand.briefing")}>
              <TextCard text={profile.brief} />
            </Section>
          )}
          <Section
            title={t("knowledge.brand.colors")}
            empty={profile.colors.length === 0 && t("knowledge.brand.noColors")}
          >
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {profile.colors.map((color) => (
                <SwatchCard key={color.hex} color={color} />
              ))}
            </div>
          </Section>
          <Section
            title={t("knowledge.brand.fonts")}
            empty={profile.fonts.length === 0 && t("knowledge.brand.noFonts")}
          >
            <div className="grid gap-4 md:grid-cols-2">
              {profile.fonts.map((font) => (
                <FontCard key={font.family} font={font} />
              ))}
            </div>
          </Section>
          <Section
            title={t("knowledge.brand.tone")}
            empty={!hasTone && t("knowledge.brand.noTone")}
          >
            <ToneCards profile={profile} />
          </Section>
          <Section
            title={t("knowledge.brand.guidelines")}
            empty={!hasGuidelines && t("knowledge.brand.noGuidelines")}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <GuidelineCard title={t("knowledge.brand.do")} items={doRules} kind="do" />
              <GuidelineCard title={t("knowledge.brand.dont")} items={dontRules} kind="dont" />
            </div>
          </Section>
          {notes && (
            <Section title={t("knowledge.brand.moreNotes")}>
              <TextCard text={notes} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}

/** A titled part of the page; `empty` replaces the content when nothing was found. */
function Section({
  title,
  empty = false,
  children,
}: {
  title: string;
  empty?: string | false;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {empty ? <p className="text-sm text-fg-muted">{empty}</p> : children}
    </section>
  );
}

/** Längerer Text in einem Rahmen, gekürzt und aufklappbar. */
function TextCard({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-stroke bg-card p-4">
      <ExpandableText
        text={text}
        className="text-sm leading-relaxed whitespace-pre-line text-fg-muted"
        clampClass="line-clamp-4"
      />
    </div>
  );
}

/** Graue Platzhalter, solange das Profil lädt. So springt die Seite danach nicht. */
function BrandSkeleton() {
  const { t } = useT();
  return (
    <div
      className="animate-pulse space-y-4"
      role="status"
      aria-label={t("knowledge.brand.loading")}
    >
      <div className="h-36 rounded-2xl border border-stroke bg-card" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-56 rounded-2xl border border-stroke bg-card" />
        ))}
      </div>
    </div>
  );
}
