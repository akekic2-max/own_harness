"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  type BrandColor,
  type BrandFont,
  type BrandProfile,
} from "@/lib/api";
import { RefreshIcon } from "./Icons";
import { formatDate, formatNumber } from "./KnowledgeOverview";

type Props = {
  refreshKey: number;
  onUploadDocument: () => void;
};

type IconProps = { className?: string };

type ViewProps = {
  profile: BrandProfile;
  documentCount: number | null;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  onUploadDocument: () => void;
};

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

function Glyph({ className, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? "h-4 w-4"}
      aria-hidden
    >
      {children}
    </svg>
  );
}

const OverviewIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18M9 9v11" />
  </Glyph>
);

const PaletteIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="8" height="8" rx="2" />
    <rect x="13" y="3" width="8" height="8" rx="2" />
    <rect x="3" y="13" width="8" height="8" rx="2" />
    <rect x="13" y="13" width="8" height="8" rx="2" />
  </Glyph>
);

const TypeIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M4 7V5h16v2M12 5v14M9 19h6" />
  </Glyph>
);

const ToneIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M4 5h16v11H9l-5 4z" />
    <path d="M8 9h8M8 12h5" />
  </Glyph>
);

const RulesIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="m3 6 1.2 1.2L6.5 4.9M3 12l1.2 1.2 2.3-2.3M3 18l1.2 1.2 2.3-2.3" />
  </Glyph>
);

const CircleCheckIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12 2.8 2.8L16 9.5" />
  </Glyph>
);

const BanIcon = (props: IconProps) => (
  <Glyph {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.7 5.7 12.6 12.6" />
  </Glyph>
);

const NAV_ITEMS: { id: string; label: string; Icon: React.ComponentType<IconProps> }[] = [
  { id: "marke-uebersicht", label: "Übersicht", Icon: OverviewIcon },
  { id: "marke-farben", label: "Farben", Icon: PaletteIcon },
  { id: "marke-schriften", label: "Schriften", Icon: TypeIcon },
  { id: "marke-tonalitaet", label: "Tonalität", Icon: ToneIcon },
  { id: "marke-richtlinien", label: "Richtlinien", Icon: RulesIcon },
];

export function BrandHub({ refreshKey, onUploadDocument }: Props) {
  const [profile, setProfile] = useState<BrandProfile | null>(null);
  const [documentCount, setDocumentCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    setRefreshError(null);
    Promise.all([api.knowledgeBrand(), api.knowledgeOverview()])
      .then(([brand, overview]) => {
        if (!active) return;
        setProfile(brand);
        setDocumentCount(overview.documents.count);
      })
      .catch((failure: unknown) => {
        if (active) setError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, attempt]);

  async function refreshBrand() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const next = await api.refreshKnowledgeBrand();
      setProfile(next);
    } catch (failure: unknown) {
      setRefreshError((failure as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-stroke bg-card p-5" role="alert">
        <p className="text-sm text-red-600 dark:text-red-400">
          Das Markenprofil konnte nicht geladen werden. {error}
        </p>
        <button
          type="button"
          onClick={() => setAttempt((value) => value + 1)}
          className={`${secondaryButton} mt-3`}
        >
          Erneut versuchen
        </button>
      </div>
    );
  }

  if (!profile) return <BrandHubSkeleton />;

  return (
    <BrandHubView
      profile={profile}
      documentCount={documentCount}
      refreshing={refreshing}
      refreshError={refreshError}
      onRefresh={() => void refreshBrand()}
      onUploadDocument={onUploadDocument}
    />
  );
}

function BrandHubView({
  profile,
  documentCount,
  refreshing,
  refreshError,
  onRefresh,
  onUploadDocument,
}: ViewProps) {
  const [activeSection, setActiveSection] = useState(NAV_ITEMS[0].id);
  const hasBrand =
    profile.colors.length > 0 ||
    profile.fonts.length > 0 ||
    profile.tone !== null ||
    Boolean(profile.brand_name) ||
    Boolean(profile.description) ||
    Boolean(profile.brief) ||
    Boolean(profile.audience) ||
    Boolean(profile.positioning) ||
    profile.notes.trim() !== "";

  useEffect(() => {
    if (!hasBrand) return;
    const elements = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (element): element is HTMLElement => element !== null,
    );
    if (elements.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((first, second) => first.boundingClientRect.top - second.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.id);
      },
      { rootMargin: "-10% 0px -70% 0px", threshold: 0 },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [hasBrand, profile]);

  function scrollToSection(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActiveSection(id);
  }

  const header = (
    <HeaderCard
      profile={profile}
      documentCount={documentCount}
      refreshing={refreshing}
      refreshError={refreshError}
      onRefresh={onRefresh}
    />
  );

  if (!hasBrand) {
    return (
      <div className="space-y-6">
        {header}
        <div className="rounded-2xl border border-stroke bg-card p-4">
          <p className="text-sm text-fg-muted">
            Noch kein Markenprofil. Lade z. B. euer Corporate-Design-Handbuch als PDF hoch –
            Farben, Schriften und Tonalität werden automatisch erkannt.
          </p>
          <button type="button" onClick={onUploadDocument} className={`${primaryButton} mt-3`}>
            Dokument hochladen
          </button>
        </div>
      </div>
    );
  }

  const tone = profile.tone;
  const doRules = tone?.do ?? [];
  const dontRules = tone?.dont ?? [];
  const guidelineCount = doRules.length + dontRules.length;
  const toneCount = tone?.traits.length ?? 0;
  const brandFieldCount = [
    profile.brand_name,
    profile.description,
    profile.brief,
    profile.audience,
    profile.positioning,
  ].filter(Boolean).length;
  const hasToneCards = Boolean(
    tone?.summary.trim() ||
      tone?.traits.length ||
      tone?.examples.length ||
      profile.audience ||
      profile.positioning,
  );

  return (
    <div className="space-y-6">
      {header}
      <div className="flex items-start gap-6">
        <nav
          aria-label="Markenprofil"
          className="sticky top-4 hidden w-52 shrink-0 self-start rounded-xl border border-stroke bg-card p-2 lg:block"
        >
          <ul className="space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const active = activeSection === item.id;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={(event) => scrollToSection(event, item.id)}
                    aria-current={active ? "true" : undefined}
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm ${
                      active
                        ? "bg-active text-fg"
                        : "text-fg-muted hover:bg-hover hover:text-fg"
                    }`}
                  >
                    <item.Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="min-w-0 max-w-[60rem] flex-1 space-y-8">
          <Section
            id="marke-uebersicht"
            icon={<OverviewIcon className="h-4 w-4" />}
            title="Über die Marke"
            count={brandFieldCount}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <InfoCard title="Beschreibung">
                <p className="text-sm leading-relaxed text-fg-muted">
                  {profile.description || "Noch keine Beschreibung erkannt."}
                </p>
              </InfoCard>
              <InfoCard title="Marken-Briefing" badge="KI-ERSTELLT">
                <p className="text-sm leading-relaxed text-fg-muted">
                  {profile.brief || "Noch kein Briefing erkannt."}
                </p>
              </InfoCard>
            </div>
          </Section>

          <Section
            id="marke-farben"
            icon={<PaletteIcon className="h-4 w-4" />}
            title="Farben"
            count={profile.colors.length}
          >
            {profile.colors.length === 0 ? (
              <p className="text-sm text-fg-muted">Noch keine Farben erkannt.</p>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {profile.colors.map((color) => (
                  <SwatchCard key={color.hex} color={color} />
                ))}
              </div>
            )}
          </Section>

          <Section
            id="marke-schriften"
            icon={<TypeIcon className="h-4 w-4" />}
            title="Schriften"
            count={profile.fonts.length}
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
          </Section>

          <Section
            id="marke-tonalitaet"
            icon={<ToneIcon className="h-4 w-4" />}
            title="Tonalität"
            count={toneCount}
          >
            {!hasToneCards ? (
              <p className="rounded-xl border border-dashed border-stroke bg-card px-4 py-4 text-sm text-fg-muted">
                Noch keine Tonalität erkannt. Lade eure Tone-of-Voice-Richtlinie hoch und klicke
                auf „Neu auslesen“.
              </p>
            ) : (
              <div className="flex gap-3 overflow-x-auto pb-2">
                {tone && tone.summary.trim() !== "" && (
                  <ToneCard title="Zusammenfassung">
                    <p className="text-sm leading-relaxed">{tone.summary}</p>
                  </ToneCard>
                )}
                {tone && tone.traits.length > 0 && (
                  <ToneCard title="Merkmale">
                    <div className="flex flex-wrap gap-1.5">
                      {tone.traits.map((trait) => (
                        <span
                          key={trait}
                          className="rounded-full border border-stroke bg-pane px-2 py-0.5 text-xs text-fg-muted"
                        >
                          {trait}
                        </span>
                      ))}
                    </div>
                  </ToneCard>
                )}
                {profile.audience && (
                  <ToneCard title="Zielgruppe">
                    <p className="text-sm leading-relaxed">{profile.audience}</p>
                  </ToneCard>
                )}
                {profile.positioning && (
                  <ToneCard title="Positionierung">
                    <p className="text-sm leading-relaxed">{profile.positioning}</p>
                  </ToneCard>
                )}
                {tone?.examples.map((example, index) => (
                  <ToneCard key={`${index}-${example.bad}`} title="Beispiel">
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <span className="mt-0.5 shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-red-600 uppercase dark:text-red-400">
                          Statt
                        </span>
                        <p className="min-w-0 text-sm text-fg-muted">{example.bad}</p>
                      </div>
                      <div className="flex gap-2">
                        <span className="mt-0.5 shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                          Besser
                        </span>
                        <p className="min-w-0 text-sm">{example.good}</p>
                      </div>
                    </div>
                  </ToneCard>
                ))}
              </div>
            )}
          </Section>

          <Section
            id="marke-richtlinien"
            icon={<RulesIcon className="h-4 w-4" />}
            title="Richtlinien"
            count={guidelineCount}
          >
            {guidelineCount === 0 ? (
              <p className="text-sm text-fg-muted">Noch keine Richtlinien erkannt.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                <GuidelineCard title="So machen wir es" items={doRules} kind="do" />
                <GuidelineCard title="Vermeiden" items={dontRules} kind="dont" />
              </div>
            )}
          </Section>

          {profile.notes.trim() !== "" && (
            <section id="marke-hinweise" className="scroll-mt-4">
              <h3 className="mb-3 text-base font-semibold">Weitere Hinweise</h3>
              <div className="rounded-2xl border border-stroke bg-card p-4">
                <p className="text-sm leading-relaxed whitespace-pre-line text-fg-muted">
                  {profile.notes}
                </p>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function HeaderCard({
  profile,
  documentCount,
  refreshing,
  refreshError,
  onRefresh,
}: {
  profile: BrandProfile;
  documentCount: number | null;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
}) {
  return (
    <div className="rounded-2xl border border-stroke bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-3xl font-semibold">{profile.brand_name || "Markenprofil"}</h2>
          <p className="mt-2 text-sm text-fg-muted">
            {profile.description || "Noch keine Beschreibung erkannt."}
          </p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-stroke px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
              MARKENPROFIL
            </span>
            {documentCount !== null && (
              <span className="text-xs text-fg-muted">
                aus {formatNumber(documentCount)}{" "}
                {documentCount === 1 ? "Dokument" : "Dokumenten"}
                {profile.updated_at ? ` · ${formatDate(profile.updated_at)}` : ""}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className={secondaryButton}
          >
            <RefreshIcon className={`mr-1.5 inline h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Lese aus …" : "Neu auslesen"}
          </button>
        </div>
      </div>
      {refreshError && (
        <p className="mt-3 text-xs text-red-600 dark:text-red-400" role="alert">
          Markenprofil konnte nicht neu ausgelesen werden. {refreshError}
        </p>
      )}
    </div>
  );
}

function Section({
  id,
  icon,
  title,
  count,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-fg-muted">{icon}</span>
        <h3 className="text-base font-semibold">{title}</h3>
        {count !== undefined && (
          <span className="text-sm tabular-nums text-fg-muted">{count}</span>
        )}
      </div>
      {children}
    </section>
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
        <h4 className="text-sm font-medium">{title}</h4>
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

function SwatchCard({ color }: { color: BrandColor }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copyHex() {
    try {
      await navigator.clipboard.writeText(color.hex);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  const tooltip = [
    color.name || color.hex,
    color.hex,
    color.rgb ? `RGB ${color.rgb}` : null,
    color.cmyk ? `CMYK ${color.cmyk}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      onClick={() => void copyHex()}
      title={tooltip}
      aria-label={`${color.name || color.hex} (${color.hex}) kopieren`}
      className="w-36 shrink-0 rounded-xl border border-stroke bg-card p-2 text-left transition-colors hover:border-fg-muted"
    >
      <span
        className="block h-24 rounded-xl border border-stroke"
        style={{ backgroundColor: color.hex }}
      />
      <span
        className="mt-2 block truncate text-sm font-medium"
        title={color.name || color.hex}
      >
        {color.name || color.hex}
      </span>
      {color.role && (
        <span className="mt-0.5 block truncate text-[11px] text-fg-muted">{color.role}</span>
      )}
      <span className="mt-0.5 flex items-center justify-between gap-1 font-mono text-xs text-fg-muted">
        <span>{color.hex}</span>
        {copied && <span className="font-sans text-[10px] text-fg">Kopiert</span>}
      </span>
    </button>
  );
}

function fontLikelyInstalled(family: string): boolean {
  if (typeof document === "undefined") return true;
  try {
    if (
      typeof document.fonts?.check === "function" &&
      !document.fonts.check(`16px "${family}"`)
    ) {
      return false;
    }
  } catch {
    return true;
  }
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return true;
  const sample = "Die schnelle Marke springt über den faulen Hund";
  context.font = "16px monospace";
  const fallbackWidth = context.measureText(sample).width;
  context.font = `16px "${family}", monospace`;
  return Math.abs(context.measureText(sample).width - fallbackWidth) > 0.1;
}

function FontCard({ font }: { font: BrandFont }) {
  const family = font.family.replace(/["\\]/g, "");
  const [installed, setInstalled] = useState(true);

  useEffect(() => {
    setInstalled(fontLikelyInstalled(family));
  }, [family]);

  const stack = `'${family}', system-ui, sans-serif`;

  return (
    <div className="rounded-2xl border border-stroke bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-2xl font-medium" style={{ fontFamily: stack }}>
            {font.family}
          </p>
          <p className="mt-2 text-sm leading-snug" style={{ fontFamily: stack }}>
            Die schnelle Marke springt über den faulen Hund
          </p>
          <p
            className="mt-1 text-xs tracking-wide text-fg-muted"
            style={{ fontFamily: stack }}
          >
            ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789
          </p>
        </div>
        <span
          aria-hidden
          className="shrink-0 text-5xl leading-none font-semibold text-fg-muted opacity-40"
          style={{ fontFamily: stack }}
        >
          Aa
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {font.role && (
          <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-fg-muted">
            {font.role}
          </span>
        )}
        {font.weights.map((weight) => (
          <span
            key={weight}
            className="rounded-full border border-stroke px-2 py-0.5 text-[11px] text-fg-muted"
          >
            {weight}
          </span>
        ))}
      </div>
      {!installed && (
        <p className="mt-3 text-xs text-fg-muted">
          Vorschau mit Ersatzschrift – Schrift ist auf diesem Gerät nicht installiert.
        </p>
      )}
    </div>
  );
}

function ToneCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="w-72 shrink-0 rounded-xl border border-stroke bg-card p-4">
      <h4 className="text-xs font-medium tracking-wide text-fg-muted uppercase">{title}</h4>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function GuidelineCard({
  title,
  items,
  kind,
}: {
  title: string;
  items: string[];
  kind: "do" | "dont";
}) {
  const [expanded, setExpanded] = useState(false);
  const isDo = kind === "do";
  const Icon = isDo ? CircleCheckIcon : BanIcon;
  const iconClass = isDo ? "text-emerald-500" : "text-red-500";
  const dotClass = isDo ? "bg-emerald-500" : "bg-red-500";
  const shown = expanded ? items : items.slice(0, 4);
  const hidden = items.length - shown.length;

  return (
    <div className="rounded-2xl border border-stroke bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 shrink-0 ${iconClass}`} />
          <h4 className="text-sm font-medium">{title}</h4>
        </div>
        <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] tabular-nums text-fg-muted">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">Keine Angaben.</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {shown.map((item) => (
              <li key={item} className="flex gap-2 text-sm">
                <span
                  aria-hidden
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`}
                />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
          {items.length > 4 && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-3 text-xs font-medium text-fg-muted hover:text-fg"
            >
              {expanded ? "Weniger anzeigen" : `Alle anzeigen (${hidden} weitere)`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function BrandHubSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Marke lädt">
      <div className="h-32 rounded-2xl border border-stroke bg-card" />
      <div className="flex gap-6">
        <div className="hidden h-56 w-52 shrink-0 rounded-xl border border-stroke bg-card lg:block" />
        <div className="min-w-0 flex-1 space-y-4">
          <div className="h-8 w-48 rounded bg-hover" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-28 rounded-2xl border border-stroke bg-card" />
            <div className="h-28 rounded-2xl border border-stroke bg-card" />
          </div>
          <div className="h-8 w-40 rounded bg-hover" />
          <div className="flex gap-3">
            {[0, 1, 2, 3].map((key) => (
              <div
                key={key}
                className="h-40 w-36 shrink-0 rounded-xl border border-stroke bg-card"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
