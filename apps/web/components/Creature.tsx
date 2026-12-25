import { useId } from "react";
import { FACES, SHAPES, type Face, type Figure } from "@/lib/creature";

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

/** Glänzende Figur eines Bots als Vektorgrafik, scharf in jeder Größe. */
export function Creature({ figure, color, working = false, className = "" }: Props) {
  // Farbverläufe werden über ihren Namen gefunden, deshalb braucht jede Figur eigene Namen.
  const id = useId();
  const shape = SHAPES[figure.shape];
  const mix = (share: number, other: string) => `color-mix(in oklab, ${color} ${share}%, ${other})`;

  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`${className} shrink-0`}>
      <defs>
        {/* Rundung: hell links oben, dunkel am unteren Rand. */}
        <radialGradient id={`${id}-body`} cx="36%" cy="24%" r="82%">
          <stop offset="0%" stopColor={mix(58, "white")} />
          <stop offset="42%" stopColor={mix(92, "white")} />
          <stop offset="100%" stopColor={mix(56, "black")} />
        </radialGradient>
        {/* Licht, das von unten zurückgeworfen wird. */}
        <radialGradient id={`${id}-bounce`} cx="60%" cy="104%" r="46%">
          <stop offset="0%" stopColor={mix(40, "white")} stopOpacity="0.85" />
          <stop offset="100%" stopColor={mix(40, "white")} stopOpacity="0" />
        </radialGradient>
        {/* Spiegelung im oberen Teil, wie bei lackierter Oberfläche. */}
        <linearGradient id={`${id}-gloss`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="white" stopOpacity="0.75" />
          <stop offset="42%" stopColor="white" stopOpacity="0.08" />
          <stop offset="50%" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>

      <path d={shape} fill={`url(#${id}-body)`} />
      <path d={shape} fill={`url(#${id}-bounce)`} />
      <path d={shape} fill={`url(#${id}-gloss)`} transform="translate(9 5) scale(0.82)" />
      <ellipse cx="33" cy="23" rx="9" ry="4.5" fill="white" opacity="0.9" transform="rotate(-32 33 23)" />

      {working ? <ThinkingFace /> : <RestingFace face={FACES[figure.face]} />}
    </svg>
  );
}

/** Gesicht im Ruhezustand. Augen und Mund kommen aus lib/creature.ts. */
function RestingFace({ face }: { face: Face }) {
  // Eine geschlossene Mundlinie ist ein offener, lachender Mund und wird gefüllt.
  const openMouth = face.mouth?.endsWith("Z");
  return (
    <g fill="none" stroke={FACE_COLOR} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={face.left} transform={LEFT_EYE} />
      <path d={face.right} transform={RIGHT_EYE} />
      {face.mouth && (
        <path
          d={face.mouth}
          transform="translate(50 68)"
          strokeWidth={openMouth ? 3 : 5.5}
          fill={openMouth ? FACE_COLOR : "none"}
        />
      )}
    </g>
  );
}

/** Nachdenklich: Blick nach oben, eine Augenbraue hochgezogen, der Mund leicht schief. */
function ThinkingFace() {
  return (
    <g fill="none" stroke={FACE_COLOR} strokeLinecap="round">
      <g className="creature-look" fill={FACE_COLOR} stroke="none">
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
