"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandColor, BrandFont, BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import {
  ExpandableText,
  RefreshButton,
  RefreshError,
  formatDate,
  formatNumber,
} from "./shared";
import { BanIcon, CircleCheckIcon } from "./icons";

export function HeaderCard({
  profile,
  documentCount,
  refreshing,
  refreshError,
  onRefresh,
}: {
  profile: BrandProfile;
  documentCount: number;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
}) {
  const { t, locale } = useT();
  return (
    <div className="rounded-2xl border border-stroke bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-3xl font-semibold">
            {profile.brand_name || t("knowledge.brand.profile")}
          </h2>
          <ExpandableText
            text={profile.description}
            emptyText={t("knowledge.brand.noDescription")}
            className="mt-2 text-sm leading-relaxed text-fg-muted"
            clampClass="line-clamp-2"
          />
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-stroke px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-fg-muted uppercase">
              {t("knowledge.brand.badge")}
            </span>
            <span className="rounded-full border border-stroke px-2.5 py-0.5 text-xs text-fg-muted">
              {t(
                documentCount === 1
                  ? "knowledge.brand.fromDocuments.one"
                  : "knowledge.brand.fromDocuments.other",
                { count: formatNumber(documentCount, locale) },
              )}
              {profile.updated_at ? ` · ${formatDate(profile.updated_at, locale)}` : ""}
            </span>
          </div>
          <RefreshButton refreshing={refreshing} onRefresh={onRefresh} />
        </div>
      </div>
      <RefreshError error={refreshError} />
    </div>
  );
}

function useHexCopy(hex: string) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return { copied, copy };
}

function colorTooltip(color: BrandColor): string {
  return [
    color.name || color.hex,
    color.hex,
    color.rgb ? `RGB ${color.rgb}` : null,
    color.cmyk ? `CMYK ${color.cmyk}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SwatchCard({ color }: { color: BrandColor }) {
  const { t } = useT();
  const { copied, copy } = useHexCopy(color.hex);
  const name = color.name || color.hex;

  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={colorTooltip(color)}
      aria-label={t("knowledge.brand.copyColorAria", { name, hex: color.hex })}
      className="w-36 shrink-0 rounded-xl border border-stroke bg-card p-2 text-left transition-colors hover:border-fg-muted"
    >
      <span
        className="block h-24 rounded-xl border border-stroke"
        style={{ backgroundColor: color.hex }}
      />
      <span className="mt-2 block truncate text-sm font-medium" title={name}>
        {name}
      </span>
      {color.role && (
        <span className="mt-0.5 block truncate text-[11px] text-fg-muted">{color.role}</span>
      )}
      <span className="mt-0.5 flex items-center justify-between gap-1 font-mono text-xs text-fg-muted">
        <span>{color.hex}</span>
        {copied && <span className="font-sans text-[10px] text-fg">{t("knowledge.brand.copied")}</span>}
      </span>
    </button>
  );
}

export function SwatchDetailCard({ color }: { color: BrandColor }) {
  const { t } = useT();
  const { copied, copy } = useHexCopy(color.hex);
  const name = color.name || color.hex;

  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={colorTooltip(color)}
      aria-label={t("knowledge.brand.copyColorAria", { name, hex: color.hex })}
      className="flex h-full w-full flex-col justify-start rounded-2xl border border-stroke bg-card p-3 text-left transition-colors hover:border-fg-muted"
    >
      <span
        className="block h-28 w-full shrink-0 rounded-xl border border-stroke"
        style={{ backgroundColor: color.hex }}
      />
      <span className="mt-3 flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium" title={name}>
            {name}
          </span>
          {color.role && <span className="mt-0.5 block truncate text-xs text-fg-muted">{color.role}</span>}
        </span>
        <span className="shrink-0 font-mono text-xs text-fg-muted">{color.hex}</span>
      </span>
      {(color.rgb || color.cmyk) && (
        <span className="mt-2 block font-mono text-[11px] text-fg-muted">
          {[color.rgb ? `RGB ${color.rgb}` : null, color.cmyk ? `CMYK ${color.cmyk}` : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
      )}
      <span className="mt-2 flex items-center justify-end gap-2 text-[10px] font-medium text-fg-muted">
        {copied ? t("knowledge.brand.copied") : t("knowledge.brand.copy")}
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
  const sample = "The quick brown fox jumps over the lazy dog";
  context.font = "16px monospace";
  const fallbackWidth = context.measureText(sample).width;
  context.font = `16px "${family}", monospace`;
  return Math.abs(context.measureText(sample).width - fallbackWidth) > 0.1;
}

export function FontCard({ font }: { font: BrandFont }) {
  const { t } = useT();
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
            {t("knowledge.brand.fontSample")}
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
        <p className="mt-3 text-xs text-fg-muted">{t("knowledge.brand.fontFallback")}</p>
      )}
    </div>
  );
}

export function hasToneContent(profile: BrandProfile): boolean {
  const tone = profile.tone;
  return Boolean(
    tone?.summary.trim() ||
      tone?.traits.length ||
      profile.audience ||
      profile.positioning,
  );
}

function ToneCard({
  title,
  wide,
  children,
}: {
  title: string;
  wide: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`${wide ? "" : "w-72 shrink-0"} rounded-2xl border border-stroke bg-card p-4`}
    >
      <h4 className="text-xs font-medium tracking-wide text-fg-muted uppercase">{title}</h4>
      <div className="mt-2">{children}</div>
    </div>
  );
}

export function ToneCards({
  profile,
  layout,
}: {
  profile: BrandProfile;
  layout: "row" | "grid";
}) {
  const { t } = useT();
  const tone = profile.tone;
  const wide = layout === "grid";
  const cards: React.ReactNode[] = [];

  if (tone && tone.summary.trim() !== "") {
    cards.push(
      <ToneCard key="summary" title={t("knowledge.tone.summary")} wide={wide}>
        <ExpandableText
          text={tone.summary}
          className="text-sm leading-relaxed"
          clampClass={wide ? "line-clamp-4" : "line-clamp-5"}
        />
      </ToneCard>,
    );
  }
  if (tone && tone.traits.length > 0) {
    cards.push(
      <ToneCard key="traits" title={t("knowledge.tone.traits")} wide={wide}>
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
      </ToneCard>,
    );
  }
  if (profile.audience) {
    cards.push(
      <ToneCard key="audience" title={t("knowledge.tone.audience")} wide={wide}>
        <ExpandableText
          text={profile.audience}
          className="text-sm leading-relaxed"
          clampClass={wide ? "line-clamp-4" : "line-clamp-5"}
        />
      </ToneCard>,
    );
  }
  if (profile.positioning) {
    cards.push(
      <ToneCard key="positioning" title={t("knowledge.tone.positioning")} wide={wide}>
        <ExpandableText
          text={profile.positioning}
          className="text-sm leading-relaxed"
          clampClass={wide ? "line-clamp-4" : "line-clamp-5"}
        />
      </ToneCard>,
    );
  }

  if (cards.length === 0) return null;

  if (layout === "row") {
    return <div className="flex gap-3 overflow-x-auto pb-2">{cards}</div>;
  }
  return <div className="grid gap-4 md:grid-cols-2">{cards}</div>;
}

export function GuidelineCard({
  title,
  items,
  kind,
  max,
}: {
  title: string;
  items: string[];
  kind: "do" | "dont";
  max?: number;
}) {
  const { t } = useT();
  const isDo = kind === "do";
  const Icon = isDo ? CircleCheckIcon : BanIcon;
  const shown = max === undefined ? items : items.slice(0, max);
  const hidden = items.length - shown.length;

  return (
    <div className="rounded-2xl border border-stroke bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 shrink-0 ${isDo ? "text-emerald-500" : "text-red-500"}`} />
          <h3 className="text-sm font-medium">{title}</h3>
        </div>
        <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] tabular-nums text-fg-muted">
          {items.length}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-fg-muted">{t("knowledge.brand.noEntries")}</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {shown.map((item, index) => (
              <li key={`${index}-${item}`} className="flex gap-2 text-sm">
                <span
                  aria-hidden
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    isDo ? "bg-emerald-500" : "bg-red-500"
                  }`}
                />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
          {hidden > 0 && (
            <p className="mt-3 text-xs text-fg-muted">
              {t(
                hidden === 1 ? "knowledge.shared.more.one" : "knowledge.shared.more.other",
                { count: hidden },
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
