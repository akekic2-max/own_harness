/** Vergleicht zwei Fassungen eines Textes Zeile für Zeile. */

export type DiffKind = "same" | "removed" | "added";

type DiffRow = { kind: DiffKind; text: string };

const DIFF_CELL_LIMIT = 1_000_000;

/** Zerlegt Text in Zeilen. Das Zeilenende am Schluss zählt nicht als eigene Zeile. */
function splitLines(value: string | null): string[] {
  if (!value) return [];
  const trimmed = value.endsWith("\n") ? value.slice(0, -1) : value;
  return trimmed === "" ? [] : trimmed.split("\n");
}

/** Zeilenweiser LCS-Diff für den mittleren, unterschiedlichen Teil. */
function lcsDiff(a: string[], b: string[]): DiffRow[] {
  const n = a.length;
  const m = b.length;
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ kind: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ kind: "removed", text: a[i] });
      i += 1;
    } else {
      rows.push({ kind: "added", text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ kind: "removed", text: a[i] });
    i += 1;
  }
  while (j < m) {
    rows.push({ kind: "added", text: b[j] });
    j += 1;
  }
  return rows;
}

/** Einfacher zeilenweiser Diff: gemeinsamer Anfang/Ende bleiben „same“, dazwischen LCS. */
export function diffLines(before: string | null, after: string | null): DiffRow[] {
  const a = splitLines(before);
  const b = splitLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const rows: DiffRow[] = a.slice(0, start).map((text) => ({ kind: "same", text }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  if (midA.length * midB.length > DIFF_CELL_LIMIT) {
    midA.forEach((text) => rows.push({ kind: "removed", text }));
    midB.forEach((text) => rows.push({ kind: "added", text }));
  } else {
    rows.push(...lcsDiff(midA, midB));
  }
  for (let index = endA; index < a.length; index += 1) {
    rows.push({ kind: "same", text: a[index] });
  }
  return rows;
}
