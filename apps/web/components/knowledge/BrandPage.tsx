"use client";

import type { BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EmptyHint } from "../EmptyHint";
import { BrandBoard } from "./BrandBoard";
import {
  ErrorCard,
  RefreshButton,
  RefreshError,
  formatDate,
  formatNumber,
  primaryButton,
} from "./shared";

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

/** Everything the documents say about the brand, or what is needed to get there. */
export function BrandPage(props: Props) {
  const { profile, error, documentCount, refreshing, onRefresh } = props;
  const { t, locale } = useT();
  if (error) {
    return (
      <ErrorCard onRetry={props.onRetry}>{t("knowledge.brand.loadError", { error })}</ErrorCard>
    );
  }
  if (!profile) return <BrandSkeleton />;

  // Ohne Inhalt hilft nur ein Dokument. Eine leere Tafel würde davon ablenken.
  if (isEmpty(profile)) {
    return (
      <>
        <EmptyHint title={t("knowledge.brand.emptyTitle")} text={t("knowledge.brand.empty")}>
          <button type="button" onClick={props.onUploadDocument} className={primaryButton}>
            {t("knowledge.brand.uploadDocument")}
          </button>
          {documentCount > 0 && <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />}
        </EmptyHint>
        <RefreshError error={props.refreshError} />
      </>
    );
  }

  const source = t(
    documentCount === 1
      ? "knowledge.brand.fromDocuments.one"
      : "knowledge.brand.fromDocuments.other",
    { count: formatNumber(documentCount, locale) },
  );
  return (
    <>
      <RefreshError error={props.refreshError} />
      <BrandBoard profile={profile} refreshing={refreshing} onRefresh={onRefresh} />
      <p className="mt-4 px-2 text-sm text-fg-subtle">
        {profile.updated_at
          ? t("knowledge.brand.asOf", { source, date: formatDate(profile.updated_at, locale) })
          : source}
      </p>
    </>
  );
}

/** Ob die Dokumente gar nichts zur Marke hergeben. Das Datum allein zählt nicht als Inhalt. */
function isEmpty({ tone, ...profile }: BrandProfile): boolean {
  const texts = [
    profile.brand_name,
    profile.description,
    profile.brief,
    profile.audience,
    profile.positioning,
    profile.notes.trim(),
    tone?.summary,
  ];
  const lists = [profile.colors, profile.fonts, tone?.traits, tone?.do, tone?.dont, tone?.examples];
  return !texts.some(Boolean) && !lists.some((list) => list?.length);
}

/** Graue Platzhalter, solange das Profil lädt. So springt die Seite danach nicht. */
function BrandSkeleton() {
  const { t } = useT();
  return (
    <div className="animate-pulse space-y-3" role="status" aria-label={t("knowledge.brand.loading")}>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="h-72 rounded-3xl bg-card lg:col-span-2" />
        <div className="h-72 rounded-3xl bg-card" />
      </div>
      <div className="h-32 rounded-3xl bg-card" />
    </div>
  );
}
