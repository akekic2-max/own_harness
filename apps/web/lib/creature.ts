/** Legt fest, wie die Figur eines Bots aussieht. Gezeichnet wird sie in `components/Creature.tsx`. */

// Zu jeder Form gehört ein Bild in `public/figures/`, gerechnet von `scripts/render_figures.py`. Die
// Reihenfolge bleibt so, weil Bots ohne eigene Auswahl ihre Form darüber bekommen.
export const SHAPE_KEYS = ["ball", "cushion", "mountain", "egg", "clover", "bell"] as const;

/** Linien um den Nullpunkt; wo Augen und Mund sitzen, bestimmt die Zeichnung. */
export type Face = { left: string; right: string; mouth?: string };

const OPEN_EYE = "M0-3V3";
const SMILING_EYE = "M-7 3Q0-7 7 3";
const SMILE = "M-8-2Q0 7 8-2";

// Gesichter in Ruhe. Jedes soll freundlich oder entspannt wirken, keines traurig oder böse. Deshalb
// hängen Augen nie schräg nach außen, und neutrale Augen bekommen einen lächelnden Mund.
export const FACES = {
  calm: { left: "M-6 0H6", right: "M-6 0H6", mouth: SMILE },
  happy: { left: SMILING_EYE, right: SMILING_EYE },
  relaxed: { left: "M-7-3Q0 6 7-3", right: "M-7-3Q0 6 7-3", mouth: SMILE },
  friendly: { left: OPEN_EYE, right: OPEN_EYE, mouth: SMILE },
  wink: { left: OPEN_EYE, right: SMILING_EYE, mouth: SMILE },
  beaming: { left: SMILING_EYE, right: SMILING_EYE, mouth: "M-9-3H9Q7 7 0 7T-9-3Z" },
} satisfies Record<string, Face>;

export type ShapeKey = (typeof SHAPE_KEYS)[number];
export type FaceKey = keyof typeof FACES;
export type Figure = { shape: ShapeKey; face: FaceKey };

export const FACE_KEYS = Object.keys(FACES) as FaceKey[];

/** So wird eine Figur gespeichert. */
export const figureText = ({ shape, face }: Figure) => `${shape}-${face}`;

/** Feste, gut gestreute Zahl aus einem Text (FNV-1a), damit derselbe Bot immer gleich aussieht. */
function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  value = Math.imul(value ^ (value >>> 15), 2246822507);
  return (value ^ (value >>> 13)) >>> 0;
}

// Für Bots ohne eigene Auswahl zählen nur die ersten vier Gesichter. So behalten Bots ihre Figur,
// wenn später weitere Gesichter dazukommen.
function figureFor(text: string): Figure {
  const number = hash(text);
  return {
    shape: SHAPE_KEYS[number % 6],
    face: FACE_KEYS[Math.floor(number / 6) % 4],
  };
}

/** Die gewählte Figur eines Bots; ohne gültige Auswahl folgt sie aus seiner ID. */
export function figureOf(agent: { id: string; figure: string | null }): Figure {
  const [shape, face] = (agent.figure ?? "").split("-");
  const known = SHAPE_KEYS.find((key) => key === shape);
  return known && face in FACES ? { shape: known, face: face as FaceKey } : figureFor(agent.id);
}

export const randomFigure = () => figureFor(String(Math.random()));
