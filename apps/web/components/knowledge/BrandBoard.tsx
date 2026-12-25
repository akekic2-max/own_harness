"use client";

import type { BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ColorBand, SideColors, splitColors, textOn } from "./BrandColors";
import { BrandFonts, fontOf } from "./BrandFonts";
import { ExpandableText } from "./shared";

const tile = "rounded-3xl bg-card p-6";

/** The brand at a glance, shown in its own colours and fonts. Parts without content are left out. */
export function BrandBoard({
  profile,
  refreshing,
  onRefresh,
}: {
  profile: BrandProfile;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t } = useT();
  const { main, side } = splitColors(profile.colors);
  const [lead, ...band] = main;
  const hasFonts = profile.fonts.length > 0;
  return (
    <div className="stagger space-y-3">
      <div className="grid gap-3 lg:grid-cols-3">
        <section
          style={lead && { backgroundColor: lead.hex, color: textOn(lead.hex) }}
          className={`flex min-h-72 flex-col justify-between gap-8 rounded-3xl bg-card p-7 ${
            hasFonts ? "lg:col-span-2" : "lg:col-span-3"
          }`}
        >
          <p className="flex justify-between gap-4 text-sm">
            <span>
              {lead?.name && `${lead.name} · `}
              {lead && <span className="font-mono text-xs">{lead.hex}</span>}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="shrink-0 font-medium hover:underline"
            >
              {refreshing ? t("knowledge.shared.refreshing") : t("knowledge.shared.refresh")}
            </button>
          </p>
          <div>
            <h2
              className="text-5xl leading-none font-semibold wrap-anywhere lg:text-7xl"
              style={fontOf(profile.fonts[0])}
            >
              {profile.brand_name || t("knowledge.brand.profile")}
            </h2>
            {profile.description && (
              <p className="mt-4 max-w-[32rem] text-[0.9375rem] leading-snug">
                {profile.description}
              </p>
            )}
          </div>
        </section>
        {hasFonts && <BrandFonts fonts={profile.fonts} className={tile} />}
      </div>

      {band.length > 0 && <ColorBand colors={band} />}
      {side.length > 0 && <SideColors colors={side} />}

      <Voice profile={profile} />
      <Examples profile={profile} />
      <Background profile={profile} />
    </div>
  );
}

/** Wie die Marke klingt und welche Regeln fürs Schreiben gelten. */
function Voice({ profile }: { profile: BrandProfile }) {
  const { t } = useT();
  const { traits = [], do: rules = [], dont: avoid = [] } = profile.tone ?? {};
  const hasSound = traits.length > 0 || Boolean(profile.audience);
  if (!hasSound && rules.length + avoid.length === 0) return null;
  return (
    <div className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))]">
      {hasSound && (
        <section className={tile}>
          <h3 className="text-sm font-medium text-fg-muted">{t("knowledge.brand.tone")}</h3>
          {traits.length > 0 && (
            <p className="mt-2 text-lg leading-snug font-semibold">{traits.join(", ")}</p>
          )}
          {profile.audience && (
            <p className="mt-3 text-sm leading-relaxed text-fg-muted">{profile.audience}</p>
          )}
        </section>
      )}
      <Rules title={t("knowledge.brand.do")} color="text-success" items={rules} />
      <Rules title={t("knowledge.brand.dont")} color="text-danger" items={avoid} />
    </div>
  );
}

/** Die Liste „So schreiben wir“ oder „Das vermeiden wir“. Ohne Einträge fehlt sie ganz. */
function Rules({ title, color, items }: { title: string; color: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className={tile}>
      <h3 className={`text-sm font-medium ${color}`}>{title}</h3>
      <ul className="mt-2 space-y-1.5 text-sm leading-snug">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

/** Beispiele zeigen den Ton schneller als jede Regel: links der alte Satz, rechts der bessere. */
function Examples({ profile }: { profile: BrandProfile }) {
  const { t } = useT();
  const examples = profile.tone?.examples ?? [];
  if (examples.length === 0) return null;
  return (
    <section className={`${tile} space-y-6`}>
      {examples.map((example) => (
        <div
          key={example.bad}
          className="grid gap-x-10 gap-y-4 text-sm leading-relaxed sm:grid-cols-2"
        >
          <p className="text-fg-muted">
            <span className="mb-1 block font-medium text-danger">{t("knowledge.brand.instead")}</span>
            {example.bad}
          </p>
          <p>
            <span className="mb-1 block font-medium text-success">{t("knowledge.brand.better")}</span>
            {example.good}
          </p>
        </div>
      ))}
    </section>
  );
}

/** Längere Texte aus den Dokumenten stehen ruhig darunter, damit die Tafel übersichtlich bleibt. */
function Background({ profile }: { profile: BrandProfile }) {
  const { t } = useT();
  const texts = [
    { label: t("knowledge.brand.briefing"), text: profile.brief },
    { label: t("knowledge.brand.positioning"), text: profile.positioning },
    { label: t("knowledge.brand.toneSummary"), text: profile.tone?.summary },
    { label: t("knowledge.brand.moreNotes"), text: profile.notes },
  ].filter((entry) => entry.text?.trim());
  if (texts.length === 0) return null;
  return (
    <dl className="divide-y divide-stroke px-2 pt-3">
      {texts.map((entry) => (
        <div key={entry.label} className="grid gap-x-8 gap-y-1 py-5 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt className="text-sm leading-6 text-fg-muted">{entry.label}</dt>
          <dd className="min-w-0 text-[0.9375rem] leading-6">
            <ExpandableText text={entry.text} className="whitespace-pre-line" clampClass="line-clamp-4" />
          </dd>
        </div>
      ))}
    </dl>
  );
}
