"use client";

import { useState } from "react";
import type { BrandChanges, BrandProfile } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { BrandSheet } from "./BrandSheet";
import {
  ErrorCard,
  RefreshButton,
  RefreshError,
  type PageHead,
  formatNumber,
} from "./shared";

type Props = {
  head: PageHead;
  profile: BrandProfile | null;
  error: string | null;
  documentCount: number;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  onRetry: () => void;
  onUploadDocument: () => void;
  onEdit: (changes: BrandChanges) => Promise<void>;
};

/** The brand profile, or the two ways to get one: upload a document or write it yourself. */
export function BrandPage(props: Props) {
  const { head, profile, error, documentCount, refreshing, onRefresh } = props;
  const { t, locale } = useT();
  const { is_admin: canEdit } = useMe();
  const [writing, setWriting] = useState(false);
  if (error) {
    return (
      <>
        {head()}
        <ErrorCard onRetry={props.onRetry}>{t("knowledge.brand.loadError", { error })}</ErrorCard>
      </>
    );
  }
  if (!profile) {
    return (
      <>
        {head()}
        <BrandSkeleton />
      </>
    );
  }

  if (isEmpty(profile) && !writing) {
    return (
      <>
        {head()}
        <EmptyHint title={t("knowledge.brand.emptyTitle")} text={t("knowledge.brand.empty")}>
          <button type="button" onClick={props.onUploadDocument} className="btn-primary">
            {t("knowledge.brand.uploadDocument")}
          </button>
          {canEdit && (
            <button type="button" onClick={() => setWriting(true)} className="btn-secondary">
              {t("knowledge.brand.createSelf")}
            </button>
          )}
          {canEdit && documentCount > 0 && <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />}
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
      {head(
        canEdit && documentCount > 0 && <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />,
      )}
      <RefreshError error={props.refreshError} />
      <BrandSheet profile={profile} canEdit={canEdit} onEdit={props.onEdit} />
      <p className="mt-auto pt-8 text-fg-muted">
        {profile.updated_at
          ? t("knowledge.brand.asOf", { source, date: formatDay(profile.updated_at, locale) })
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
    <div className="animate-pulse space-y-8" role="status" aria-label={t("knowledge.brand.loading")}>
      <div className="h-20 max-w-xl rounded-3xl bg-card" />
      <div className="h-40 rounded-3xl bg-card" />
      <div className="h-28 rounded-3xl bg-card" />
    </div>
  );
}
