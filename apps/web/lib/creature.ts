/** Legt fest, wie die Figur eines Bots aussieht. Gezeichnet wird sie in `components/Creature.tsx`. */

// Umrisse in einem Feld von 100 × 100. Sie unterscheiden sich so stark, dass man sie auch in der
// kleinsten Größe (20 Pixel) auseinanderhält.
export const SHAPES = {
  ball: "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
  cushion: "M50 8C85 8 92 15 92 50S85 92 50 92 8 85 8 50 15 8 50 8Z",
  mountain:
    "M50 7C62 7 69 17 77 33C87 53 97 66 93 79C89 92 70 92 50 92S11 92 7 79C3 66 13 53 23 33C31 17 38 7 50 7Z",
  egg: "M62 9C86 13 98 34 94 56C90 80 67 93 44 91C19 89 3 71 7 50C11 27 36 5 62 9Z",
  clover:
    "M50 14.6A25 25 0 0 1 85.4 50A25 25 0 0 1 50 85.4A25 25 0 0 1 14.6 50A25 25 0 0 1 50 14.6Z",
  bell: "M50 7C77 7 91 27 91 53V79C91 89 85 92 76 92H24C15 92 9 89 9 79V53C9 27 23 7 50 7Z",
};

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

export type ShapeKey = keyof typeof SHAPES;
export type FaceKey = keyof typeof FACES;
export type Figure = { shape: ShapeKey; face: FaceKey };

export const SHAPE_KEYS = Object.keys(SHAPES) as ShapeKey[];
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
  if (shape in SHAPES && face in FACES) return { shape: shape as ShapeKey, face: face as FaceKey };
  return figureFor(agent.id);
}

export const randomFigure = () => figureFor(String(Math.random()));
