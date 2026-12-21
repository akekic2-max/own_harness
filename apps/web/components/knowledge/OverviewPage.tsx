"use client";

import type { BrandProfile, KnowledgeOverview } from "@/lib/api";
import { useT } from "@/lib/i18n";
import {
  ErrorCard,
  ExpandableText,
  TypeBadge,
  documentKind,
  formatDate,
  formatNumber,
  formatSize,
  primaryButton,
} from "./shared";
import {
  FontCard,
  GuidelineCard,
  HeaderCard,
  SwatchCard,
  ToneCards,
  hasToneContent,
} from "./BrandCards";
import { BotList } from "./PeopleLists";
import type { SectionKey } from "./KnowledgeNav";
import {
  BotsIcon,
  DocumentsIcon,
  GuidelinesIcon,
  OverviewIcon,
  PaletteIcon,
  RulesIcon,
  ToneIcon,
  TypeIcon,
} from "./icons";

type Props = {
  overview: KnowledgeOverview | null;
  overviewError: string | null;
  onRetryOverview: () => void;
  profile: BrandProfile | null;
  profileError: string | null;
  onRetryProfile: () => void;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  onUploadDocument: () => void;
  onNavigate: (section: SectionKey) => void;
};

export function OverviewPage({
  overview,
  overviewError,
  onRetryOverview,
  profile,
  profileError,
  onRetryProfile,
  refreshing,
  refreshError,
  onRefresh,
  onUploadDocument,
  onNavigate,
}: Props) {
  const { t, locale } = useT();
  if (overviewError) {
    return (
      <ErrorCard onRetry={onRetryOverview}>
        {t("knowledge.info.overviewError", { error: overviewError })}
      </ErrorCard>
    );
  }
  if (!overview || (!profile && !profileError)) return <OverviewSkeleton />;

  const { rules, documents, agents } = overview;
  const colorCount = profile ? profile.colors.length : overview.brand.color_count;
  const fontCount = profile ? profile.fonts.length : overview.brand.font_count;
  const brandUpdated = profile?.updated_at ?? overview.brand.updated_at;
  const stats = [
    {
      label: t("knowledge.nav.rules"),
      value: formatNumber(rules.count, locale),
      sub: rules.updated_at
        ? t("knowledge.overview.stat.rulesUpdated", {
            date: formatDate(rules.updated_at, locale),
          })
        : t("knowledge.shared.noneYet"),
    },
    {
      label: t("knowledge.nav.documents"),
      value: formatNumber(documents.count, locale),
      sub:
        documents.total_pages > 0
          ? `${formatSize(documents.total_size, locale)} · ${t(
              documents.total_pages === 1
                ? "knowledge.shared.pages.one"
                : "knowledge.shared.pages.other",
              { count: formatNumber(documents.total_pages, locale) },
            )}`
          : formatSize(documents.total_size, locale),
    },
    {
      label: t("knowledge.overview.stat.colors"),
      value: formatNumber(colorCount, locale),
      sub: brandUpdated
        ? t("knowledge.overview.stat.lastUpdated", {
            date: formatDate(brandUpdated, locale),
          })
        : t("knowledge.shared.noneYet"),
    },
    {
      label: t("knowledge.nav.fonts"),
      value: formatNumber(fontCount, locale),
      sub:
        fontCount > 0
          ? t("knowledge.overview.stat.fromDocuments")
          : t("knowledge.shared.noneYet"),
    },
  ];
  const doRules = profile?.tone?.do ?? [];
  const dontRules = profile?.tone?.dont ?? [];
  const guidelineCount = doRules.length + dontRules.length;
  const brandFieldCount = profile
    ? [
        profile.brand_name,
        profile.description,
        profile.brief,
        profile.audience,
        profile.positioning,
      ].filter(Boolean).length
    : 0;
  const shownRules = rules.items.slice(0, 6);
  const remainingRules = rules.count - shownRules.length;
  const shownColors = profile ? profile.colors.slice(0, 8) : [];
  const hiddenColors = profile ? profile.colors.length - shownColors.length : 0;
  const newestDocuments = documents.latest.slice(0, 4);
  const hasBrandContent = Boolean(
    profile &&
      (profile.colors.length > 0 ||
        profile.fonts.length > 0 ||
        profile.tone !== null ||
        profile.brand_name ||
        profile.description ||
        profile.brief ||
        profile.audience ||
        profile.positioning ||
        profile.notes.trim() !== ""),
  );

  return (
    <div className="space-y-8">
      {profile ? (
        <HeaderCard
          profile={profile}
          documentCount={documents.count}
          refreshing={refreshing}
          refreshError={refreshError}
          onRefresh={onRefresh}
        />
      ) : (
        <ErrorCard onRetry={onRetryProfile}>
          {t("knowledge.brand.loadError", { error: profileError ?? "" })}
        </ErrorCard>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-stroke bg-card p-4">
            <p className="text-xs text-fg-muted">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
            <p className="mt-1 truncate text-xs text-fg-muted">{stat.sub}</p>
          </div>
        ))}
      </div>

      {profile && !hasBrandContent && (
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-sm text-fg-muted">{t("knowledge.overview.noBrand")}</p>
          <button type="button" onClick={onUploadDocument} className={`${primaryButton} mt-3`}>
            {t("knowledge.shared.uploadDocument")}
          </button>
        </div>
      )}

      {profile && (
        <>
          <OverviewSection
            icon={<OverviewIcon className="h-4 w-4" />}
            title={t("knowledge.overview.aboutBrand")}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <InfoCard title={t("knowledge.overview.description")}>
                <ExpandableText
                  text={profile.description}
                  emptyText={t("knowledge.brand.noDescription")}
                  className="text-sm leading-relaxed text-fg-muted"
                  clampClass="line-clamp-4"
                />
              </InfoCard>
              <InfoCard
                title={t("knowledge.overview.briefing")}
                badge={t("knowledge.overview.aiGenerated")}
              >
                <ExpandableText
                  text={profile.brief}
                  emptyText={t("knowledge.overview.noBriefing")}
                  className="text-sm leading-relaxed text-fg-muted"
                  clampClass="line-clamp-4"
                />
              </InfoCard>
            </div>
          </OverviewSection>

          <OverviewSection
            icon={<GuidelinesIcon className="h-4 w-4" />}
            title={t("knowledge.nav.guidelines")}
            action={
              <SectionLink
                label={t("knowledge.shared.showAll")}
                onClick={() => onNavigate("guidelines")}
              />
            }
          >
            {guidelineCount === 0 ? (
              <p className="text-sm text-fg-muted">{t("knowledge.brand.noGuidelines")}</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <GuidelineCard
                  title={t("knowledge.brand.do")}
                  items={doRules}
                  kind="do"
                  max={3}
                />
                <GuidelineCard
                  title={t("knowledge.brand.dont")}
                  items={dontRules}
                  kind="dont"
                  max={3}
                />
              </div>
            )}
          </OverviewSection>

          <OverviewSection
            icon={<PaletteIcon className="h-4 w-4" />}
            title={t("knowledge.nav.colors")}
            action={
              <SectionLink
                label={t("knowledge.shared.showAll")}
                onClick={() => onNavigate("colors")}
              />
            }
          >
            {profile.colors.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("knowledge.brand.noColors")}</p>
            ) : (
              <div className="flex items-center gap-3 overflow-x-auto pb-2">
                {shownColors.map((color) => (
                  <SwatchCard key={color.hex} color={color} />
                ))}
                {hiddenColors > 0 && (
                  <span className="shrink-0 text-xs text-fg-muted">
                    {t(
                      hiddenColors === 1
                        ? "knowledge.shared.more.one"
                        : "knowledge.shared.more.other",
                      { count: hiddenColors },
                    )}
                  </span>
                )}
              </div>
            )}
          </OverviewSection>

          <OverviewSection
            icon={<TypeIcon className="h-4 w-4" />}
            title={t("knowledge.nav.fonts")}
            action={
              <SectionLink
                label={t("knowledge.shared.showAll")}
                onClick={() => onNavigate("fonts")}
              />
            }
          >
            {profile.fonts.length === 0 ? (
              <p className="text-sm text-fg-muted">{t("knowledge.brand.noFonts")}</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {profile.fonts.map((font) => (
                  <FontCard key={font.family} font={font} />
                ))}
              </div>
            )}
          </OverviewSection>

          <OverviewSection
            icon={<ToneIcon className="h-4 w-4" />}
            title={t("knowledge.nav.tone")}
            action={
              <SectionLink
                label={t("knowledge.shared.showAll")}
                onClick={() => onNavigate("tone")}
              />
            }
          >
            {!hasToneContent(profile) ? (
              <p className="rounded-xl border border-dashed border-stroke bg-card px-4 py-4 text-sm text-fg-muted">
                {t("knowledge.brand.noTone")}
              </p>
            ) : (
              <ToneCards profile={profile} layout="row" />
            )}
          </OverviewSection>
        </>
      )}

      <OverviewSection
        icon={<RulesIcon className="h-4 w-4" />}
        title={t("knowledge.nav.rules")}
        action={
          <SectionLink
            label={t("knowledge.shared.edit")}
            onClick={() => onNavigate("rules")}
          />
        }
      >
        <div className="rounded-2xl border border-stroke bg-card p-4">
          {rules.count === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-fg-muted">{t("knowledge.overview.noRules")}</p>
              <button
                type="button"
                onClick={() => onNavigate("rules")}
                className={primaryButton}
              >
                {t("knowledge.overview.createRules")}
              </button>
            </div>
          ) : (
            <div>
              <ul className="space-y-2">
                {shownRules.map((item, index) => (
                  <li key={`${index}-${item}`} className="flex gap-2 text-sm">
                    <span
                      aria-hidden
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
                    />
                    <span className="min-w-0">{item}</span>
                  </li>
                ))}
              </ul>
              {remainingRules > 0 && (
                <p className="mt-2 text-xs text-fg-muted">
                  {t(
                    remainingRules === 1
                      ? "knowledge.shared.more.one"
                      : "knowledge.shared.more.other",
                    { count: remainingRules },
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      </OverviewSection>

      <OverviewSection
        icon={<DocumentsIcon className="h-4 w-4" />}
        title={t("knowledge.nav.documents")}
        action={
          <SectionLink
            label={t("knowledge.shared.showAll")}
            onClick={() => onNavigate("documents")}
          />
        }
      >
        {documents.count === 0 ? (
          <div className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <p className="text-sm text-fg-muted">{t("knowledge.documents.empty")}</p>
            <button type="button" onClick={onUploadDocument} className={primaryButton}>
              {t("knowledge.shared.uploadDocument")}
            </button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {newestDocuments.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-3 rounded-2xl border border-stroke bg-card px-3 py-2.5"
              >
                <TypeBadge kind={documentKind(doc.name)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={doc.name}>
                    {doc.name}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {formatSize(doc.size, locale)} · {formatDate(doc.uploaded_at, locale)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </OverviewSection>

      <OverviewSection
        icon={<BotsIcon className="h-4 w-4" />}
        title={t("knowledge.overview.botsWithAccess")}
        action={
          <SectionLink
            label={t("knowledge.shared.showAll")}
            onClick={() => onNavigate("bots")}
          />
        }
      >
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-xs text-fg-muted">{t("knowledge.info.description")}</p>
          <div className="mt-3">
            <BotList agents={agents} />
          </div>
        </div>
      </OverviewSection>
    </div>
  );
}

function OverviewSection({
  icon,
  title,
  action,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-fg-muted">{icon}</span>
        <h2 className="text-base font-semibold">{title}</h2>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

function SectionLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 text-xs font-medium text-fg-muted hover:text-fg"
    >
      {label}
    </button>
  );
}

function InfoCard({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-stroke bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {badge && (
          <span className="text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function OverviewSkeleton() {
  const { t } = useT();
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label={t("knowledge.overview.loading")}>
      <div className="h-36 rounded-2xl border border-stroke bg-card" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="rounded-2xl border border-stroke bg-card p-4">
            <div className="h-3 w-16 rounded bg-hover" />
            <div className="mt-3 h-7 w-20 rounded bg-hover" />
            <div className="mt-2 h-3 w-24 rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((key) => (
          <div key={key} className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <div className="h-4 w-40 rounded bg-hover" />
            <div className="h-3 w-3/4 rounded bg-hover" />
            <div className="h-3 w-2/3 rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1].map((key) => (
          <div key={key} className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <div className="h-4 w-32 rounded bg-hover" />
            <div className="h-3 w-4/5 rounded bg-hover" />
            <div className="h-3 w-3/5 rounded bg-hover" />
          </div>
        ))}
      </div>
    </div>
  );
}
