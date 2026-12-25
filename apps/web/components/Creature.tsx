import { useId } from "react";
import { FACES, type Face, type Figure } from "@/lib/creature";

type Props = {
  figure: Figure;
  color: string;
  /** Der Bot arbeitet gerade: Er blickt nachdenklich nach oben. */
  working?: boolean;
  className?: string;
};

const FACE_COLOR = "#fffaf0";
const LEFT_EYE = "translate(33 50)";
const RIGHT_EYE = "translate(67 50)";

/**
 * Zahlen für den Farbfilter, der aus einem Bild von `render_figures.py` die Farbe des Bots macht.
 *
 * Rot, Grün und Blau im Bild sind die Anteile von Grundfarbe, hellem Ton und Weiß; was fehlt, ist
 * der dunkle Ton. Jede Zeile rechnet einen Farbkanal aus, die letzte lässt die Deckung gleich.
 */
function tint(color: string): string {
  const rows = [1, 3, 5].map((at) => {
    const base = parseInt(color.slice(at, at + 2), 16) / 255;
    const dark = base * 0.42;
    const light = Math.min(base * 1.25 + 0.16, 1);
    return [base - dark, light - dark, 1 - dark, 0, dark].map((n) => n.toFixed(3)).join(" ");
  });
  return [...rows, "0 0 0 1 0"].join(" ");
}

/** Glänzende 3D-Figur eines Bots: ein gerechneter Körper, darauf das Gesicht als scharfe Linien. */
export function Creature({ figure, color, working = false, className = "" }: Props) {
  // Der Farbfilter wird über seinen Namen gefunden, deshalb braucht jede Figur einen eigenen.
  const filter = useId();
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`${className} shrink-0`}>
      <filter id={filter} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
        <feColorMatrix values={tint(color)} />
      </filter>
      <image
        href={`/figures/${figure.shape}.webp`}
        width="100"
        height="100"
        filter={`url(#${filter})`}
      />
      {/* Derselbe Umriss leicht versetzt und dunkel lässt das Gesicht aufliegen statt aufgemalt wirken. */}
      <g opacity="0.28" transform="translate(0.8 2)">
        {working ? <ThinkingFace color="black" /> : <RestingFace face={FACES[figure.face]} color="black" />}
      </g>
      {working ? (
        <ThinkingFace color={FACE_COLOR} />
      ) : (
        <RestingFace face={FACES[figure.face]} color={FACE_COLOR} />
      )}
    </svg>
  );
}

function RestingFace({ face, color }: { face: Face; color: string }) {
  // Eine geschlossene Mundlinie ist ein offener, lachender Mund und wird gefüllt.
  const openMouth = face.mouth?.endsWith("Z");
  return (
    <g fill="none" stroke={color} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={face.left} transform={LEFT_EYE} />
      <path d={face.right} transform={RIGHT_EYE} />
      {face.mouth && (
        <path
          d={face.mouth}
          transform="translate(50 68)"
          strokeWidth={openMouth ? 3 : 5.5}
          fill={openMouth ? color : "none"}
        />
      )}
    </g>
  );
}

/** Nachdenklich: Blick nach oben, eine Augenbraue hochgezogen, der Mund leicht schief. */
function ThinkingFace({ color }: { color: string }) {
  return (
    <g fill="none" stroke={color} strokeLinecap="round">
      <g className="creature-look" fill={color} stroke="none">
        <g className="creature-blink">
          <ellipse rx="6.5" ry="9" transform={LEFT_EYE} />
          <ellipse rx="6.5" ry="9" transform={RIGHT_EYE} />
        </g>
      </g>
      <path d="M-8 1Q0-3 8 1" transform="translate(32 33)" strokeWidth="5" />
      <path d="M-8 2Q1-6 9 0" transform="translate(68 27)" strokeWidth="5" />
      <path d="M-6 1L6-2" transform="translate(48 69)" strokeWidth="5" />
    </g>
  );
}
