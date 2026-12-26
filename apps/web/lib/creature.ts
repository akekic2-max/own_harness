/** Legt fest, wie die Figur eines Bots aussieht. Gezeichnet wird sie in `components/Creature.tsx`. */

// Zu jeder Form gibt es je Farbe ein Bild in `public/figures/`, gerechnet von
// `scripts/render_figures.py`, zu jedem Gesicht eines für alle Farben. Die Reihenfolge bleibt so,
// weil Bots ohne eigene Auswahl ihre Form darüber bekommen.
export const SHAPE_KEYS = ["ball", "cushion", "mountain", "egg", "clover", "bell"] as const;

// Gesichter in Ruhe. Jedes soll freundlich oder entspannt wirken, keines traurig oder böse.
export const FACE_KEYS = ["calm", "happy", "relaxed", "friendly", "wink", "beaming"] as const;

// Farben zur Auswahl. Eine neue Farbe braucht auch neue Bilder.
export const BOT_COLORS = [
  "#2563eb",
  "#16a34a",
  "#c026d3",
  "#dc2626",
  "#d97706",
  "#0891b2",
  "#7c3aed",
  "#db2777",
];

export type ShapeKey = (typeof SHAPE_KEYS)[number];
export type FaceKey = (typeof FACE_KEYS)[number];
export type Figure = { shape: ShapeKey; face: FaceKey };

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
  const knownShape = SHAPE_KEYS.find((key) => key === shape);
  const knownFace = FACE_KEYS.find((key) => key === face);
  return knownShape && knownFace ? { shape: knownShape, face: knownFace } : figureFor(agent.id);
}

export const randomFigure = () => figureFor(String(Math.random()));

export const randomColor = () => BOT_COLORS[Math.floor(Math.random() * BOT_COLORS.length)];
