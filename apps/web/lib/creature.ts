/** Legt fest, wie die Figur eines Bots aussieht. Gezeichnet wird sie in `components/Creature.tsx`. */

// Umrisse in einem Feld von 100 × 100. Sie unterscheiden sich so stark, dass man sie auch in der
// kleinsten Größe (20 Pixel) auseinanderhält.
const SHAPES = [
  // Kugel
  "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
  // Kissen
  "M50 8C85 8 92 15 92 50S85 92 50 92 8 85 8 50 15 8 50 8Z",
  // Berg
  "M50 7C62 7 69 17 77 33C87 53 97 66 93 79C89 92 70 92 50 92S11 92 7 79C3 66 13 53 23 33C31 17 38 7 50 7Z",
  // Schräges Ei
  "M62 9C86 13 98 34 94 56C90 80 67 93 44 91C19 89 3 71 7 50C11 27 36 5 62 9Z",
  // Kleeblatt
  "M50 14.6A25 25 0 0 1 85.4 50A25 25 0 0 1 50 85.4A25 25 0 0 1 14.6 50A25 25 0 0 1 50 14.6Z",
  // Glocke
  "M50 7C77 7 91 27 91 53V79C91 89 85 92 76 92H24C15 92 9 89 9 79V53C9 27 23 7 50 7Z",
];

// Ruhige Gesichter für Bots, die gerade nichts tun. Jedes Paar ist erst das linke, dann das rechte
// Auge, gezeichnet als Linie um den Nullpunkt.
const RESTING_EYES: [string, string][] = [
  // Gelassen
  ["M-7 0H7", "M-7 0H7"],
  // Zufrieden
  ["M-7 3Q0-7 7 3", "M-7 3Q0-7 7 3"],
  // Schläfrig
  ["M-7-3Q0 6 7-3", "M-7-3Q0 6 7-3"],
  // Verträumt
  ["M-7 3L7-3", "M-7-3L7 3"],
];

export type Look = { shape: string; restingEyes: [string, string] };

/** Feste, gut gestreute Zahl aus einem Text (FNV-1a), damit derselbe Bot überall und immer gleich aussieht. */
function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  value = Math.imul(value ^ (value >>> 15), 2246822507);
  return (value ^ (value >>> 13)) >>> 0;
}

/** Form und Ruhegesicht folgen allein aus der ID. So hat auch jeder neue Bot sofort eine Figur. */
export function lookOf(agentId: string): Look {
  const number = hash(agentId);
  return {
    shape: SHAPES[number % SHAPES.length],
    restingEyes: RESTING_EYES[Math.floor(number / SHAPES.length) % RESTING_EYES.length],
  };
}
