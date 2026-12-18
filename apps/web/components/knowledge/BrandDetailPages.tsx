"use client";

import type { BrandProfile } from "@/lib/api";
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
  count,
  refreshing,
  refreshError,
  onRefresh,
}: {
  title: string;
  icon: React.ReactNode;
  count?: number;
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
          {count !== undefined && (
            <span className="text-sm tabular-nums text-fg-muted">{count}</span>
          )}
        </div>
        <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />
      </div>
      <RefreshError error={refreshError} />
    </div>
  );
}

function BrandDetailSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Marke lädt">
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
  if (error) {
    return (
      <ErrorCard onRetry={onRetry}>
        Das Markenprofil konnte nicht geladen werden. {error}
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
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  return (
    <div>
      <BrandPageHeader
        title="Farben"
        icon={<PaletteIcon className="h-5 w-5" />}
        count={profile.colors.length}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {profile.colors.length === 0 ? (
        <p className="text-sm text-fg-muted">Noch keine Farben erkannt.</p>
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
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  return (
    <div>
      <BrandPageHeader
        title="Schriften"
        icon={<TypeIcon className="h-5 w-5" />}
        count={profile.fonts.length}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {profile.fonts.length === 0 ? (
        <p className="text-sm text-fg-muted">Noch keine Schriften erkannt.</p>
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
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  const tone = profile.tone;
  return (
    <div>
      <BrandPageHeader
        title="Tonalität"
        icon={<ToneIcon className="h-5 w-5" />}
        count={tone?.traits.length ?? 0}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {!hasToneContent(profile) ? (
        <p className="rounded-xl border border-dashed border-stroke bg-card px-4 py-4 text-sm text-fg-muted">
          Noch keine Tonalität erkannt. Lade eure Tone-of-Voice-Richtlinie hoch und klicke auf
          „Neu auslesen“.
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
  if (!profile) return <BrandLoadState error={error} onRetry={onRetry} />;
  const tone = profile.tone;
  const doRules = tone?.do ?? [];
  const dontRules = tone?.dont ?? [];
  const guidelineCount = doRules.length + dontRules.length;

  return (
    <div>
      <BrandPageHeader
        title="Richtlinien"
        icon={<GuidelinesIcon className="h-5 w-5" />}
        count={guidelineCount}
        refreshing={refreshing}
        refreshError={refreshError}
        onRefresh={onRefresh}
      />
      {guidelineCount === 0 ? (
        <p className="text-sm text-fg-muted">Noch keine Richtlinien erkannt.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <GuidelineCard title="So machen wir es" items={doRules} kind="do" />
          <GuidelineCard title="Vermeiden" items={dontRules} kind="dont" />
        </div>
      )}

      {profile.notes.trim() !== "" && (
        <section className="mt-8">
          <h3 className="mb-3 text-base font-semibold">Weitere Hinweise</h3>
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
