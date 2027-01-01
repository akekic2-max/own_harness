/** Rückmeldung unter einem Formular. */
export type Hint = { text: string; error: boolean } | null;

/** Zeigt die Rückmeldung, Fehler in Rot. Ein Vorleseprogramm liest Fehler sofort vor. */
export function StatusText({ hint }: { hint: Hint }) {
  if (!hint) return null;
  return (
    <p role={hint.error ? "alert" : "status"} className={`text-sm ${hint.error ? "text-danger" : "text-fg-muted"}`}>
      {hint.text}
    </p>
  );
}
