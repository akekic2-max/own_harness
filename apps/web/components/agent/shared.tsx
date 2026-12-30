/** Rückmeldung unter einem Formular. */
export type Hint = { text: string; error: boolean } | null;

/** Abschnitt mit Überschrift, in allen Reitern gleich. */
export function Section({
  label,
  action,
  children,
}: {
  label?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      {(label || action) && (
        <div className="mb-2 flex items-center justify-between gap-3">
          {label && <h2 className="text-base font-semibold">{label}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Rückmeldung nach dem Speichern, Fehler in Rot. */
export function StatusText({ hint }: { hint: Hint }) {
  if (!hint) return null;
  return (
    <p
      role="status"
      className={`text-xs ${hint.error ? "text-danger" : "text-fg-muted"}`}
    >
      {hint.text}
    </p>
  );
}
