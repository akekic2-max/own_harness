// Steht am Dokument, damit es auch das eigene Fenster der App lesen kann, siehe isAnswering in apps/desktop/main.js.
const MARK = "data-answering";

let arriving = 0;

/**
 * Vermerkt, dass gerade eine Antwort eintrifft, bis `answer` fertig ist. Ein Neustart nach einem Update würde sie
 * abbrechen und wartet darauf.
 */
export async function markAnswering(answer: Promise<void>) {
  count(1);
  try {
    await answer;
  } finally {
    count(-1);
  }
}

// Mehrere Bots können gleichzeitig antworten.
function count(change: number) {
  arriving += change;
  document.documentElement.toggleAttribute(MARK, arriving > 0);
}

/** Trifft gerade eine Antwort ein? */
export const isAnswering = () => arriving > 0;
