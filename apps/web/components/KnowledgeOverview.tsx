"use client";

import { CheckIcon } from "./Icons";

import { useEffect, useState } from "react";
import {
  api,
  type BrandProfile,
  type KnowledgeOverview as KnowledgeOverviewData,
} from "@/lib/api";

export type DocumentKind = "pdf" | "docx" | "txt" | "md";

type Props = {
  refreshKey: number;
  onEditRules: () => void;
  onOpenDocuments: () => void;
  onUploadDocument: () => void;
  onOpenBrand: () => void;
};

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

const TYPE_LABELS: Record<DocumentKind, string> = {
  pdf: "PDF",
  docx: "DOCX",
  txt: "TXT",
  md: "MD",
};

const TYPE_BADGE: Record<DocumentKind, string> = {
  pdf: "bg-red-500/15 text-red-600 dark:text-red-400",
  docx: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
  txt: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  md: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
};

const TYPE_BAR_ORDER: DocumentKind[] = ["pdf", "docx", "txt", "md"];

export function documentKind(name: string): DocumentKind | null {
  const suffix = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (suffix === "pdf" || suffix === "docx" || suffix === "txt" || suffix === "md") {
    return suffix;
  }
  return null;
}

export function TypeBadge({ kind }: { kind: DocumentKind | null }) {
  if (!kind) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-hover px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
        Datei
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${TYPE_BADGE[kind]}`}
    >
      {TYPE_LABELS[kind]}
    </span>
  );
}

export function KnowledgeOverview({
  refreshKey,
  onEditRules,
  onOpenDocuments,
  onUploadDocument,
  onOpenBrand,
}: Props) {
  const [overview, setOverview] = useState<KnowledgeOverviewData | null>(null);
  const [profile, setProfile] = useState<BrandProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setOverview(null);
    setProfile(null);
    setError(null);
    Promise.all([api.knowledgeOverview(), api.knowledgeBrand()])
      .then(([data, brand]) => {
        if (!active) return;
        setOverview(data);
        setProfile(brand);
      })
      .catch((failure: unknown) => {
        if (active) setError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, attempt]);

  if (error) {
    return (
      <div className="rounded-2xl border border-stroke bg-card p-5" role="alert">
        <p className="text-sm text-red-600 dark:text-red-400">
          Die Übersicht konnte nicht geladen werden. {error}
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

  if (!overview) return <OverviewSkeleton />;

  const { rules, documents, memories, agents } = overview;
  const brand: BrandProfile = profile ?? {
    colors: [],
    fonts: [],
    tone: null,
    brand_name: null,
    description: null,
    brief: null,
    audience: null,
    positioning: null,
    notes: "",
    updated_at: overview.brand.updated_at,
    generated_by: null,
  };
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
  const shownRules = rules.items.slice(0, 8);
  const remainingRules = rules.count - shownRules.length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-stroke bg-card p-4">
            <p className="text-xs text-fg-muted">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
            <p className="mt-1 truncate text-xs text-fg-muted">{stat.sub}</p>
          </div>
        ))}
      </div>

      <BrandCompactCard profile={brand} onOpenBrand={onOpenBrand} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Unternehmensregeln"
          action={<CardAction label="Bearbeiten" onClick={onEditRules} />}
        >
          {rules.count === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-fg-muted">
                Noch keine Regeln. Lege fest, was für alle Bots gilt – z. B. Anrede, Tonalität,
                No-Gos.
              </p>
              <button type="button" onClick={onEditRules} className={primaryButton}>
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
        </Card>

        <Card
          title="Neueste Dokumente"
          action={<CardAction label="Alle anzeigen" onClick={onOpenDocuments} />}
        >
          {documents.count === 0 ? (
            <div className="space-y-3">
              <p className="text-sm text-fg-muted">Noch keine Dokumente.</p>
              <button type="button" onClick={onUploadDocument} className={primaryButton}>
                Dokument hochladen
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-stroke">
              {documents.latest.map((doc) => (
                <li key={doc.id} className="flex items-center gap-2.5 py-2 first:pt-0 last:pb-0">
                  <TypeBadge kind={documentKind(doc.name)} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium" title={doc.name}>
                    {doc.name}
                  </span>
                  <span className="shrink-0 text-xs text-fg-muted">
                    {formatSize(doc.size)} · {formatDate(doc.uploaded_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Dateitypen">
          <div className="space-y-3">
            {TYPE_BAR_ORDER.map((kind) => {
              const count = documents.by_type[kind];
              const share = documents.count > 0 ? (count / documents.count) * 100 : 0;
              return (
                <div key={kind} className="flex items-center gap-3">
                  <span className="w-10 shrink-0 text-xs text-fg-muted">{TYPE_LABELS[kind]}</span>
                  <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-hover">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums">{count}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card title="Gelernt über Personen">
          <p className="text-xs text-fg-muted">
            Was Bots über einzelne Teammitglieder gelernt haben.
          </p>
          {memories.length === 0 ? (
            <p className="mt-3 text-sm text-fg-muted">Noch nichts über Personen gelernt.</p>
          ) : (
            <ul className="mt-2 divide-y divide-stroke">
              {memories.map((memory) => (
                <li
                  key={memory.owner}
                  className="flex items-center gap-3 py-2 first:pt-0 last:pb-0"
                >
                  <span
                    aria-hidden
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-active text-xs font-semibold"
                  >
                    {memory.owner.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{memory.owner}</p>
                    <p className="text-xs text-fg-muted">
                      {formatNumber(memory.entries)}{" "}
                      {memory.entries === 1 ? "Eintrag" : "Einträge"} ·{" "}
                      {formatDate(memory.updated_at)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section aria-labelledby="knowledge-bots" className="rounded-2xl border border-stroke bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="knowledge-bots" className="text-sm font-semibold">
            Gilt für {agents.length === 1 ? "1 Bot" : `alle ${agents.length} Bots`}
          </h3>
          <p className="text-xs text-fg-muted">
            Jeder Bot liest Regeln und Markenprofil bei jedem Gespräch und durchsucht die Dokumente bei Bedarf.
          </p>
        </div>
        {agents.length === 0 ? (
          <p className="mt-3 text-sm text-fg-muted">Noch keine Bots.</p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {agents.map((agent) => (
              <li
                key={agent.id}
                className="flex items-center gap-3 rounded-xl border border-stroke bg-pane px-3 py-2.5"
              >
                <span
                  aria-hidden
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                  style={{ backgroundColor: agent.color }}
                >
                  {agent.name.trim().slice(0, 1).toUpperCase() || "?"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{agent.name}</span>
                  <span className="block truncate text-xs text-fg-muted">Regeln · Marke · Dokumente</span>
                </span>
                <CheckIcon className="h-4 w-4 shrink-0 text-emerald-500" aria-label="hat Zugriff" />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function BrandCompactCard({
  profile,
  onOpenBrand,
}: {
  profile: BrandProfile;
  onOpenBrand: () => void;
}) {
  const shownColors = profile.colors.slice(0, 10);
  const hiddenColors = profile.colors.length - shownColors.length;
  const traits = profile.tone?.traits.slice(0, 4) ?? [];
  const hiddenTraits = (profile.tone?.traits.length ?? 0) - traits.length;
  const fontNames = profile.fonts.map((font) => font.family).join(", ");
  const hasContent =
    profile.colors.length > 0 || profile.fonts.length > 0 || traits.length > 0;

  return (
    <Card title="Marke" action={<CardAction label="Marke öffnen" onClick={onOpenBrand} />}>
      {!hasContent ? (
        <p className="text-sm text-fg-muted">
          Noch keine Markendaten erkannt. Öffne die Marke, um Farben, Schriften und Tonalität
          auszulesen.
        </p>
      ) : (
        <div className="space-y-3">
          {profile.colors.length > 0 && (
            <div className="flex items-center gap-1.5" aria-label="Markenfarben">
              {shownColors.map((color) => (
                <span
                  key={color.hex}
                  title={`${color.name || color.hex} · ${color.hex}`}
                  className="h-5 w-5 shrink-0 rounded-full border border-stroke"
                  style={{ backgroundColor: color.hex }}
                />
              ))}
              {hiddenColors > 0 && (
                <span className="text-xs text-fg-muted">+{hiddenColors}</span>
              )}
            </div>
          )}
          {profile.fonts.length > 0 && (
            <p className="truncate text-sm text-fg-muted" title={fontNames}>
              Schriften: <span className="text-fg">{fontNames}</span>
            </p>
          )}
          {traits.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {traits.map((trait) => (
                <span
                  key={trait}
                  className="rounded-full border border-stroke bg-pane px-2 py-0.5 text-xs text-fg-muted"
                >
                  {trait}
                </span>
              ))}
              {hiddenTraits > 0 && (
                <span className="text-xs text-fg-muted">+{hiddenTraits}</span>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-stroke bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function CardAction({ label, onClick }: { label: string; onClick: () => void }) {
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

function OverviewSkeleton() {
  return (
    <div className="animate-pulse space-y-4" role="status" aria-label="Übersicht lädt">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="rounded-2xl border border-stroke bg-card p-4">
            <div className="h-3 w-16 rounded bg-hover" />
            <div className="mt-3 h-7 w-20 rounded bg-hover" />
            <div className="mt-2 h-3 w-24 rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
        <div className="h-4 w-32 rounded bg-hover" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((key) => (
            <div key={key} className="space-y-2">
              <div className="h-20 rounded-xl bg-hover" />
              <div className="h-3 w-20 rounded bg-hover" />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((key) => (
          <div key={key} className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <div className="h-4 w-40 rounded bg-hover" />
            <div className="h-3 w-3/4 rounded bg-hover" />
            <div className="h-3 w-2/3 rounded bg-hover" />
            <div className="h-3 w-4/5 rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1].map((key) => (
          <div key={key} className="space-y-3 rounded-2xl border border-stroke bg-card p-4">
            <div className="h-4 w-32 rounded bg-hover" />
            <div className="h-2 w-full rounded bg-hover" />
            <div className="h-2 w-full rounded bg-hover" />
            <div className="h-2 w-full rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className="h-12 rounded-2xl border border-stroke bg-card" />
    </div>
  );
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function formatNumber(value: number): string {
  return value.toLocaleString("de-DE");
}
