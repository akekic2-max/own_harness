import { BOT_COLORS, type Figure } from "@/lib/creature";

type Props = {
  figure: Figure;
  color: string;
  /** Der Bot arbeitet gerade: Er blickt nachdenklich nach oben. */
  working?: boolean;
  className?: string;
};

// Für Farben außerhalb der Auswahl, etwa aus einer eigenen `team.toml`, gibt es keine Bilder.
const NEUTRAL = "#525252";

// Der Berg ist oben schmal. Sein Gesicht sitzt tiefer und ist kleiner, sonst ragen die Brauen heraus.
const MOUNTAIN_FACE = "translate(5 12) scale(0.9)";

/** 3D-Figur eines Bots: der Körper in seiner Farbe, darüber das Gesicht als eigenes Bild. */
export function Creature({ figure, color, working = false, className = "" }: Props) {
  const known = BOT_COLORS.find((item) => item === color.toLowerCase()) ?? NEUTRAL;
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`${className} shrink-0`}>
      <Layer name={`${figure.shape}-${known.slice(1)}`} />
      <g transform={figure.shape === "mountain" ? MOUNTAIN_FACE : undefined}>
        {working ? (
          <>
            <Layer name="face-thinking" />
            {/* Die Augen sind ein eigenes Bild, damit nur sie umherblicken und blinzeln. */}
            <g className="creature-look">
              <g className="creature-blink">
                <Layer name="face-thinking-eyes" />
              </g>
            </g>
          </>
        ) : (
          <Layer name={`face-${figure.face}`} />
        )}
      </g>
    </svg>
  );
}

/** Ein Bild aus `scripts/render_figures.py`; alle sind gleich groß und liegen genau übereinander. */
function Layer({ name }: { name: string }) {
  return <image href={`/figures/${name}.webp`} width="100" height="100" />;
}
