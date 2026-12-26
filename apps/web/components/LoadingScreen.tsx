"use client";

import { useT } from "@/lib/i18n";
import { StatusLine } from "./goals/StatusLine";

/**
 * Ganze Seite, solange die App startet. Alle Startschritte nutzen sie, damit die Zeile zwischendurch
 * nicht springt. Sie ist klein, weil das Laden meist nur kurz dauert.
 */
export function LoadingScreen() {
  const { t } = useT();
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <StatusLine text={t("common.loading")} />
    </main>
  );
}
