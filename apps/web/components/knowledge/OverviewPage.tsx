"use client";

import type { BrandProfile, KnowledgeOverview } from "@/lib/api";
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
import { BotList, MemoryList } from "./PeopleLists";
import type { SectionKey } from "./KnowledgeNav";
import {
  BotsIcon,
  DocumentsIcon,
  GuidelinesIcon,
  LearnedIcon,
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
  if (overviewError) {
    return (
      <ErrorCard onRetry={onRetryOverview}>
        Die Übersicht konnte nicht geladen werden. {overviewError}
      </ErrorCard>
    );
  }
  if (!overview || (!profile && !profileError)) return <OverviewSkeleton />;

  const { rules, documents, memories, agents } = overview;
  const colorCount = profile ? profile.colors.length : overview.brand.color_count;
  const fontCount = profile ? profile.fonts.length : overview.brand.font_count;
  const brandUpdated = profile?.updated_at ?? overview.brand.updated_at;
  const stats = [
    {
      label: "Regeln",
      value: formatNumber(rules.count),
      sub: rules.updated_at ? `zuletzt geändert ${formatDate(rules.updated_at)}` : "noch keine",
    },
    {
      label: "Dokumente",
      value: formatNumber(documents.count),
      sub:
        documents.total_pages > 0
          ? `${formatSize(documents.total_size)} · ${formatNumber(
              documents.total_pages,
            )} ${documents.total_pages === 1 ? "Seite" : "Seiten"}`
          : formatSize(documents.total_size),
    },
    {
      label: "Markenfarben",
      value: formatNumber(colorCount),
      sub: brandUpdated ? `zuletzt ${formatDate(brandUpdated)}` : "noch keine",
    },
    {
      label: "Schriften",
      value: formatNumber(fontCount),
      sub: fontCount > 0 ? "aus Dokumenten" : "noch keine",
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
          Das Markenprofil konnte nicht geladen werden. {profileError}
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
          <p className="text-sm text-fg-muted">
            Noch kein Markenprofil. Lade z. B. euer Corporate-Design-Handbuch als PDF hoch –
            Farben, Schriften und Tonalität werden automatisch erkannt.
          </p>
          <button type="button" onClick={onUploadDocument} className={`${primaryButton} mt-3`}>
            Dokument hochladen
          </button>
        </div>
      )}

      {profile && (
        <>
          <OverviewSection
            icon={<OverviewIcon className="h-4 w-4" />}
            title="Über die Marke"
            count={brandFieldCount}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <InfoCard title="Beschreibung">
                <ExpandableText
                  text={profile.description}
                  emptyText="Noch keine Beschreibung erkannt."
                  className="text-sm leading-relaxed text-fg-muted"
                  clampClass="line-clamp-4"
                />
              </InfoCard>
              <InfoCard title="Marken-Briefing" badge="KI-ERSTELLT">
                <ExpandableText
                  text={profile.brief}
                  emptyText="Noch kein Briefing erkannt."
                  className="text-sm leading-relaxed text-fg-muted"
                  clampClass="line-clamp-4"
                />
              </InfoCard>
            </div>
          </OverviewSection>

          <OverviewSection
            icon={<GuidelinesIcon className="h-4 w-4" />}
            title="Richtlinien"
            count={guidelineCount}
            action={
              <SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("guidelines")} />
            }
          >
            {guidelineCount === 0 ? (
              <p className="text-sm text-fg-muted">Noch keine Richtlinien erkannt.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <GuidelineCard
                  title="So machen wir es"
                  items={doRules}
                  kind="do"
                  max={3}
                />
                <GuidelineCard title="Vermeiden" items={dontRules} kind="dont" max={3} />
              </div>
            )}
          </OverviewSection>

          <OverviewSection
            icon={<PaletteIcon className="h-4 w-4" />}
            title="Farben"
            count={profile.colors.length}
            action={<SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("colors")} />}
          >
            {profile.colors.length === 0 ? (
              <p className="text-sm text-fg-muted">Noch keine Farben erkannt.</p>
            ) : (
              <div className="flex items-center gap-3 overflow-x-auto pb-2">
                {shownColors.map((color) => (
                  <SwatchCard key={color.hex} color={color} />
                ))}
                {hiddenColors > 0 && (
                  <span className="shrink-0 text-xs text-fg-muted">
                    +{hiddenColors} weitere
                  </span>
                )}
              </div>
            )}
          </OverviewSection>

          <OverviewSection
            icon={<TypeIcon className="h-4 w-4" />}
            title="Schriften"
            count={profile.fonts.length}
            action={<SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("fonts")} />}
          >
            {profile.fonts.length === 0 ? (
              <p className="text-sm text-fg-muted">Noch keine Schriften erkannt.</p>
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
            title="Tonalität"
            count={profile.tone?.traits.length ?? 0}
            action={<SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("tone")} />}
          >
            {!hasToneContent(profile) ? (
              <p className="rounded-xl border border-dashed border-stroke bg-card px-4 py-4 text-sm text-fg-muted">
                Noch keine Tonalität erkannt. Lade eure Tone-of-Voice-Richtlinie hoch und klicke
                auf „Neu auslesen“.
              </p>
            ) : (
              <ToneCards profile={profile} layout="row" />
            )}
          </OverviewSection>
        </>
      )}

      <OverviewSection
        icon={<RulesIcon className="h-4 w-4" />}
        title="Regeln"
        count={rules.count}
        action={<SectionLink label="Bearbeiten" onClick={() => onNavigate("rules")} />}
      >
        <div className="rounded-2xl border border-stroke bg-card p-4">
          {rules.count === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-fg-muted">
                Noch keine Regeln. Lege fest, was für alle Bots gilt – z. B. Anrede, Tonalität,
                No-Gos.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("rules")}
                className={primaryButton}
              >
                Regeln anlegen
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
                <p className="mt-2 text-xs text-fg-muted">+{remainingRules} weitere</p>
              )}
            </div>
          )}
        </div>
      </OverviewSection>

      <OverviewSection
        icon={<DocumentsIcon className="h-4 w-4" />}
        title="Dokumente"
        count={documents.count}
        action={
          <SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("documents")} />
        }
      >
        {documents.count === 0 ? (
          <div className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <p className="text-sm text-fg-muted">Noch keine Dokumente.</p>
            <button type="button" onClick={onUploadDocument} className={primaryButton}>
              Dokument hochladen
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
                    {formatSize(doc.size)} · {formatDate(doc.uploaded_at)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </OverviewSection>

      <OverviewSection
        icon={<LearnedIcon className="h-4 w-4" />}
        title="Gelernt über Personen"
        count={memories.length}
        action={<SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("learned")} />}
      >
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-xs text-fg-muted">
            Was Bots über einzelne Teammitglieder gelernt haben.
          </p>
          <div className="mt-3">
            <MemoryList memories={memories} />
          </div>
        </div>
      </OverviewSection>

      <OverviewSection
        icon={<BotsIcon className="h-4 w-4" />}
        title="Bots mit Zugriff"
        count={agents.length}
        action={<SectionLink label="Alle anzeigen ›" onClick={() => onNavigate("bots")} />}
      >
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-xs text-fg-muted">
            Jeder Bot liest Regeln und Markenprofil bei jedem Gespräch und durchsucht die
            Dokumente bei Bedarf.
          </p>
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
  count,
  action,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-fg-muted">{icon}</span>
        <h2 className="text-base font-semibold">{title}</h2>
        {count !== undefined && (
          <span className="text-sm tabular-nums text-fg-muted">{formatNumber(count)}</span>
        )}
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
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Übersicht lädt">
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
