"use client";

import type { BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { formatDate } from "../knowledge/shared";

/** ENTWURF. Zwei Varianten für die Seite „Marke“. Danach fliegt eine davon raus. */
type Props = { profile: BrandProfile; documentCount: number; onRefresh: () => void };

/** Helle Schrift auf dunkler Farbe und umgekehrt, damit Text auf jeder Markenfarbe lesbar ist. */
function textOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#111113" : "#ffffff";
}

function useSource(profile: BrandProfile, count: number) {
  const { locale } = useT();
  const from = count === 1 ? "Aus 1 Dokument" : `Aus ${count} Dokumenten`;
  return profile.updated_at ? `${from}, Stand ${formatDate(profile.updated_at, locale)}` : from;
}

/** Die Farben als ein zusammenhängendes Band; die Hauptfarbe bekommt am meisten Platz. */
function ColorBand({ colors, className }: { colors: BrandProfile["colors"]; className: string }) {
  return (
    <div className={`flex overflow-hidden ${className}`}>
      {colors.map((color, index) => (
        <button
          key={color.hex}
          type="button"
          title={`${color.hex} kopieren`}
          onClick={() => void navigator.clipboard.writeText(color.hex)}
          style={{ backgroundColor: color.hex, color: textOn(color.hex), flexGrow: index === 0 && colors.length > 2 ? 2 : 1 }}
          className="flex basis-0 flex-col justify-end p-5 text-left hover:opacity-95"
        >
          <span className="text-base font-semibold">{color.name ?? color.hex}</span>
          <span className="mt-0.5 text-xs opacity-80">
            {color.role} · <span className="font-mono">{color.hex}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/* ---------- Variante A: eine ruhige Seite zum Lesen, ganz ohne Kästen ---------- */

export function BrandCalm({ profile, documentCount, onRefresh }: Props) {
  const source = useSource(profile, documentCount);
  return (
    <article className="space-y-11">
      <header>
        <h2 className="text-[2.75rem] leading-none font-semibold tracking-[-0.03em]">{profile.brand_name}</h2>
        <p className="mt-4 max-w-[38rem] text-lg leading-relaxed text-fg-muted">
          {profile.description} {profile.brief}
        </p>
        <p className="mt-4 text-sm text-fg-subtle">
          {source} ·{" "}
          <button type="button" onClick={onRefresh} className="font-medium text-fg hover:underline">
            Neu auslesen
          </button>
        </p>
      </header>
      <ColorBand colors={profile.colors} className="h-40 rounded-3xl" />
      <dl className="divide-y divide-stroke border-t border-stroke text-[0.9375rem]">
        <Line label="Schrift">
          {profile.fonts.map((font) => (
            <span key={font.family} className="block">
              <span className="text-2xl font-semibold" style={{ fontFamily: `"${font.family}", var(--font-sans)` }}>
                {font.family}
              </span>
              <span className="ml-3 text-sm text-fg-muted">
                {font.role}, {font.weights.join(" und ")}
              </span>
            </span>
          ))}
        </Line>
        <Line label="Ton">{profile.tone?.summary}</Line>
        <Line label="Für wen">{profile.audience}</Line>
        <Line label="So schreiben wir">
          <List items={profile.tone?.do ?? []} />
        </Line>
        <Line label="Das vermeiden wir">
          <List items={profile.tone?.dont ?? []} />
        </Line>
      </dl>
    </article>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-baseline gap-2 py-5 sm:grid-cols-[11rem_1fr]">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/* ---------- Variante B: Markentafel, alles auf einen Blick ---------- */

export function BrandBoard({ profile, documentCount, onRefresh }: Props) {
  const source = useSource(profile, documentCount);
  const main = profile.colors[0]?.hex ?? "#18181a";
  const font = profile.fonts[0];
  const tile = "rounded-3xl bg-card p-6";
  return (
    <div className="stagger grid gap-3 lg:grid-cols-6">
      <section
        style={{ backgroundColor: main, color: textOn(main) }}
        className="flex min-h-64 flex-col justify-between rounded-3xl p-7 lg:col-span-4"
      >
        <p className="flex justify-between gap-4 text-sm">
          <span className="opacity-80">
            {profile.colors[0]?.name} · <span className="font-mono text-xs">{main}</span>
          </span>
          <button type="button" onClick={onRefresh} className="font-medium hover:underline">
            Neu auslesen
          </button>
        </p>
        <div>
          <h2 className="text-5xl leading-none font-semibold tracking-[-0.035em]">{profile.brand_name}</h2>
          <p className="mt-3 max-w-md text-base leading-snug opacity-90">{profile.description}</p>
        </div>
      </section>
      <section className={`${tile} flex flex-col justify-between lg:col-span-2`}>
        <p className="text-sm text-fg-muted">Schrift</p>
        <div>
          <p className="text-8xl leading-none font-semibold tracking-[-0.05em]" style={{ fontFamily: `"${font?.family}", var(--font-sans)` }}>
            Aa
          </p>
          <p className="mt-4 text-base font-semibold">{font?.family}</p>
          <p className="text-sm text-fg-muted">{font?.role}</p>
        </div>
      </section>
      <ColorBand colors={profile.colors.slice(1)} className="h-32 rounded-3xl lg:col-span-6" />
      <section className={`${tile} lg:col-span-2`}>
        <p className="text-sm text-fg-muted">Ton</p>
        <p className="mt-2 text-lg leading-snug font-semibold">{profile.tone?.summary}</p>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">{profile.audience}</p>
      </section>
      <section className={`${tile} lg:col-span-2`}>
        <p className="text-sm font-medium text-success">So schreiben wir</p>
        <div className="mt-2 text-sm leading-relaxed">
          <List items={profile.tone?.do ?? []} />
        </div>
      </section>
      <section className={`${tile} lg:col-span-2`}>
        <p className="text-sm font-medium text-danger">Das vermeiden wir</p>
        <div className="mt-2 text-sm leading-relaxed">
          <List items={profile.tone?.dont ?? []} />
        </div>
      </section>
      <p className="pt-2 text-sm text-fg-subtle lg:col-span-6">{source}</p>
    </div>
  );
}
