import { useId } from "react";
import { lookOf } from "@/lib/creature";

type Props = {
  agentId: string;
  color: string;
  /** Der Bot arbeitet gerade: offene Augen, die sich umsehen. */
  working: boolean;
  className?: string;
};

const EYE_COLOR = "#fffaf0";
const LEFT_EYE = "translate(33 52)";
const RIGHT_EYE = "translate(67 52)";

/** Glänzende Figur eines Bots als Vektorgrafik, scharf in jeder Größe. */
export function Creature({ agentId, color, working, className = "" }: Props) {
  // Farbverläufe werden über ihren Namen gefunden, deshalb braucht jede Figur eigene Namen.
  const id = useId();
  const { shape, restingEyes } = lookOf(agentId);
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

      {working ? (
        <g className="creature-look" fill={EYE_COLOR}>
          <g className="creature-blink">
            <rect x="-6.5" y="-13" width="13" height="26" rx="6.5" transform={LEFT_EYE} />
            <rect x="-6.5" y="-13" width="13" height="26" rx="6.5" transform={RIGHT_EYE} />
          </g>
        </g>
      ) : (
        <g fill="none" stroke={EYE_COLOR} strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round">
          <path d={restingEyes[0]} transform={LEFT_EYE} />
          <path d={restingEyes[1]} transform={RIGHT_EYE} />
        </g>
      )}
    </svg>
  );
}
