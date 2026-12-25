"use client";

import type { BrandColor, BrandFont, BrandProfile } from "@/lib/api";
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
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? "#1b1b1c" : "#ffffff";
}

function useSource(profile: BrandProfile, count: number) {
  const { locale } = useT();
  const from = count === 1 ? "Aus 1 Dokument" : `Aus ${count} Dokumenten`;
  return profile.updated_at ? `${from}, Stand ${formatDate(profile.updated_at, locale)}` : from;
}

/** Wichtige Farben kommen groß ins Band, Verlaufs- und Nebenfarben klein darunter. */
function splitColors(colors: BrandColor[]) {
  const main = colors.filter((color) => color.role && color.role !== "Verlauf");
  if (main.length === 0) return { main: colors, side: [] };
  return { main, side: colors.filter((color) => !main.includes(color)) };
}

const fontOf = (font?: BrandFont) => ({
  fontFamily: font ? `"${font.family}", var(--font-sans)` : undefined,
});

function ColorBand({ colors, className }: { colors: BrandColor[]; className: string }) {
  return (
    <div className={`flex overflow-hidden ${className}`}>
      {colors.map((color, index) => (
        <button
          key={color.hex}
          type="button"
          title={`${color.hex} kopieren`}
          onClick={() => void navigator.clipboard.writeText(color.hex)}
          style={{
            backgroundColor: color.hex,
            color: textOn(color.hex),
            flexGrow: index === 0 && colors.length > 2 ? 1.6 : 1,
          }}
          className="flex min-w-0 basis-0 flex-col justify-end p-4 text-left hover:opacity-95"
        >
          <span className="w-full truncate text-sm font-semibold">{color.name ?? color.hex}</span>
          <span className="w-full truncate text-xs opacity-85">{color.role}</span>
          <span className="mt-0.5 font-mono text-xs opacity-85">{color.hex}</span>
        </button>
      ))}
    </div>
  );
}

function SideColors({ colors }: { colors: BrandColor[] }) {
  if (colors.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2.5">
      {colors.map((color) => (
        <li key={color.hex} className="flex items-center gap-2 text-xs text-fg-muted">
          <span className="h-6 w-6 rounded-full border border-stroke" style={{ backgroundColor: color.hex }} />
          {color.name && color.name !== color.hex && <span className="text-fg">{color.name}</span>}
          <span className="font-mono">{color.hex}</span>
        </li>
      ))}
    </ul>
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

function Example({ profile }: { profile: BrandProfile }) {
  const example = profile.tone?.examples[0];
  if (!example) return null;
  return (
    <div className="grid gap-x-10 gap-y-4 text-sm leading-relaxed sm:grid-cols-2">
      <p className="text-fg-muted">
        <span className="mb-1 block font-medium text-danger">Statt</span>
        {example.bad}
      </p>
      <p>
        <span className="mb-1 block font-medium text-success">Besser</span>
        {example.good}
      </p>
    </div>
  );
}

/* ---------- Variante A: eine ruhige Seite zum Lesen, ganz ohne Kästen ---------- */

export function BrandCalm({ profile, documentCount, onRefresh }: Props) {
  const source = useSource(profile, documentCount);
  const { main, side } = splitColors(profile.colors);
  return (
    <article className="space-y-10">
      <header>
        <h2 className="text-6xl leading-none font-semibold" style={fontOf(profile.fonts[0])}>
          {profile.brand_name}
        </h2>
        <p className="mt-5 max-w-[42rem] text-lg leading-relaxed text-fg-muted">{profile.description}</p>
        <p className="mt-4 text-sm text-fg-subtle">
          {source} ·{" "}
          <button type="button" onClick={onRefresh} className="font-medium text-fg hover:underline">
            Neu auslesen
          </button>
        </p>
      </header>
      <div className="space-y-4">
        <ColorBand colors={main} className="h-36 rounded-3xl" />
        <SideColors colors={side} />
      </div>
      <dl className="divide-y divide-stroke border-t border-stroke text-[0.9375rem] leading-relaxed">
        <Line label="Schriften">
          <div className="flex flex-wrap gap-x-12 gap-y-4">
            {profile.fonts.map((font) => (
              <div key={font.family}>
                <p className="text-2xl leading-tight" style={fontOf(font)}>{font.family}</p>
                <p className="mt-1 text-sm text-fg-muted">{font.role}</p>
              </div>
            ))}
          </div>
        </Line>
        <Line label="Ton">{profile.tone?.summary}</Line>
        <Line label="Für wen">{profile.audience}</Line>
        <Line label="So schreiben wir">
          <List items={profile.tone?.do ?? []} />
        </Line>
        <Line label="Das vermeiden wir">
          <List items={profile.tone?.dont ?? []} />
        </Line>
        <Line label="Beispiel">
          <Example profile={profile} />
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

/* ---------- Variante B: Markentafel, alles auf einen Blick ---------- */

export function BrandBoard({ profile, documentCount, onRefresh }: Props) {
  const source = useSource(profile, documentCount);
  const { main, side } = splitColors(profile.colors);
  const lead = main[0]?.hex ?? "#18181a";
  const [first, ...others] = profile.fonts;
  const tile = "rounded-3xl bg-card p-6";
  return (
    <div className="stagger grid gap-3 lg:grid-cols-6">
      <section
        style={{ backgroundColor: lead, color: textOn(lead) }}
        className="flex min-h-72 flex-col justify-between rounded-3xl p-7 lg:col-span-4"
      >
        <p className="flex justify-between gap-4 text-sm">
          <span>
            {main[0]?.name} · <span className="font-mono text-xs">{lead}</span>
          </span>
          <button type="button" onClick={onRefresh} className="font-medium hover:underline">
            Neu auslesen
          </button>
        </p>
        <div>
          <h2 className="text-7xl leading-none font-semibold" style={fontOf(first)}>
            {profile.brand_name}
          </h2>
          <p className="mt-4 max-w-[32rem] text-[0.9375rem] leading-snug">{profile.description}</p>
        </div>
      </section>
      <section className={`${tile} flex flex-col justify-between lg:col-span-2`}>
        <div>
          <p className="text-8xl leading-none font-semibold" style={fontOf(first)}>Aa</p>
          <p className="mt-4 text-lg leading-tight" style={fontOf(first)}>{first?.family}</p>
          <p className="text-xs text-fg-muted">{first?.role}</p>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          {others.map((font) => (
            <div key={font.family}>
              <p className="truncate text-lg leading-tight" style={fontOf(font)}>{font.family}</p>
              <p className="text-xs text-fg-muted">{font.role}</p>
            </div>
          ))}
        </div>
      </section>
      <ColorBand colors={main.slice(1)} className="h-32 rounded-3xl lg:col-span-6" />
      {side.length > 0 && (
        <div className="px-2 py-2 lg:col-span-6">
          <SideColors colors={side} />
        </div>
      )}
      <section className={`${tile} lg:col-span-2`}>
        <h3 className="text-sm font-medium text-fg-muted">So klingen wir</h3>
        <p className="mt-2 text-lg leading-snug font-semibold">{profile.tone?.traits.join(", ")}</p>
        <p className="mt-3 text-sm leading-relaxed text-fg-muted">{profile.audience}</p>
      </section>
      <section className={`${tile} lg:col-span-2`}>
        <h3 className="text-sm font-medium text-success">So schreiben wir</h3>
        <div className="mt-2 text-sm leading-snug">
          <List items={profile.tone?.do ?? []} />
        </div>
      </section>
      <section className={`${tile} lg:col-span-2`}>
        <h3 className="text-sm font-medium text-danger">Das vermeiden wir</h3>
        <div className="mt-2 text-sm leading-snug">
          <List items={profile.tone?.dont ?? []} />
        </div>
      </section>
      <section className={`${tile} lg:col-span-6`}>
        <Example profile={profile} />
      </section>
      <p className="pt-2 text-sm text-fg-subtle lg:col-span-6">{source}</p>
    </div>
  );
}
