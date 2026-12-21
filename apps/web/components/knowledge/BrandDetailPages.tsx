"use client";

import type { BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import {
  ErrorCard,
  ExpandableText,
  RefreshButton,
  RefreshError,
} from "./shared";
import {
  FontCard,
  GuidelineCard,
  SwatchDetailCard,
  ToneCards,
  hasToneContent,
} from "./BrandCards";
import { GuidelinesIcon, PaletteIcon, ToneIcon, TypeIcon } from "./icons";

export type BrandPageProps = {
  profile: BrandProfile | null;
  error: string | null;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  onRetry: () => void;
};

function BrandPageHeader({
  title,
  icon,
  refreshing,
  refreshError,
  onRefresh,
}: {
  title: string;
  icon: React.ReactNode;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
}) {
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-fg-muted">{icon}</span>
          <h2 className="text-xl font-semibold">{title}</h2>
        </div>
        <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />
      </div>
      <RefreshError error={refreshError} />
    </div>
  );
}

function BrandDetailSkeleton() {
  const { t } = useT();
  return (
    <div
      className="animate-pulse space-y-4"
      role="status"
      aria-label={t("knowledge.brand.loading")}
    >
      <div className="h-8 w-48 rounded bg-hover" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((key) => (
          <div
            key={key}
            className="h-56 rounded-2xl border border-stroke bg-card"
          />
        ))}
      </div>
    </div>
  );
}

function BrandLoadState({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  const { t } = useT();
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>
        {t("knowledge.brand.loadError", { error })}
      </ErrorCard>
    );
  }
  return <BrandDetailSkeleton />;
}

export function ColorsPage({
  profile,
  error,
  refreshing,
  refreshError,
  onRefresh,
  onRetry,
}: BrandPageProps) {
  const { t } = useT();
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  return (
    <div>
      <BrandPageHeader
        title={t("knowledge.nav.colors")}
        icon={<PaletteIcon className="h-5 w-5" />}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {profile.colors.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("knowledge.brand.noColors")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {profile.colors.map((color) => (
            <SwatchDetailCard key={color.hex} color={color} />
          ))}
        </div>
      )}
    </div>
  );
}

export function FontsPage({
  profile,
  error,
  refreshing,
  refreshError,
  onRefresh,
  onRetry,
}: BrandPageProps) {
  const { t } = useT();
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  return (
    <div>
      <BrandPageHeader
        title={t("knowledge.nav.fonts")}
        icon={<TypeIcon className="h-5 w-5" />}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {profile.fonts.length === 0 ? (
        <p className="text-sm text-fg-muted">{t("knowledge.brand.noFonts")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {profile.fonts.map((font) => (
            <FontCard key={font.family} font={font} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TonePage({
  profile,
  error,
  refreshing,
  refreshError,
  onRefresh,
  onRetry,
}: BrandPageProps) {
  const { t } = useT();
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  return (
    <div>
      <BrandPageHeader
        title={t("knowledge.nav.tone")}
        icon={<ToneIcon className="h-5 w-5" />}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {!hasToneContent(profile) ? (
        <p className="rounded-xl border border-dashed border-stroke bg-card px-4 py-4 text-sm text-fg-muted">
          {t("knowledge.brand.noTone")}
        </p>
      ) : (
        <ToneCards profile={profile} layout="grid" />
      )}
    </div>
  );
}

export function GuidelinesPage({
  profile,
  error,
  refreshing,
  refreshError,
  onRefresh,
  onRetry,
}: BrandPageProps) {
  const { t } = useT();
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  const tone = profile.tone;
  const doRules = tone?.do ?? [];
  const dontRules = tone?.dont ?? [];
  const guidelineCount = doRules.length + dontRules.length;

  return (
    <div>
      <BrandPageHeader
        title={t("knowledge.nav.guidelines")}
        icon={<GuidelinesIcon className="h-5 w-5" />}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {guidelineCount === 0 ? (
        <p className="text-sm text-fg-muted">{t("knowledge.brand.noGuidelines")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <GuidelineCard title={t("knowledge.brand.do")} items={doRules} kind="do" />
          <GuidelineCard title={t("knowledge.brand.dont")} items={dontRules} kind="dont" />
        </div>
      )}

      {profile.notes.trim() !== "" && (
        <section className="mt-8">
          <h3 className="mb-3 text-base font-semibold">{t("knowledge.brand.moreNotes")}</h3>
          <div className="rounded-2xl border border-stroke bg-card p-4">
            <ExpandableText
              text={profile.notes}
              className="text-sm leading-relaxed whitespace-pre-line text-fg-muted"
              clampClass="line-clamp-4"
            />
          </div>
        </section>
      )}
    </div>
  );
}
