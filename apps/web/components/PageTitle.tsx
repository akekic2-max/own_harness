import type { ReactNode } from "react";

/** Oben auf jeder Seite: links der Titel, rechts die Knöpfe für das Wichtigste. */
export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-5.5 flex min-h-11.5 flex-wrap items-center gap-2.5">
      <h1 className="mr-auto text-3xl font-bold">{title}</h1>
      {children}
    </header>
  );
}
