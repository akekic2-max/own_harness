"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { CheckIcon, ChevronIcon } from "./Icons";

/** Eine entschiedene Karte: zugeklappt steht das Ergebnis in einer Zeile, aufgeklappt der Rest. */
export function DecidedCard({
  result,
  title,
  allowed,
  message,
  children,
}: {
  result: string;
  title: string;
  allowed: boolean;
  /** Was die Person dem Bot geantwortet hat. */
  message?: string;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <details className="group rounded-xl surface px-4 py-2.5 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        {allowed && <CheckIcon className="h-4 w-4 shrink-0 text-success" />}
        <span className="shrink-0 text-fg-muted">{result}</span>
        <span className="min-w-0 truncate font-medium">{title}</span>
        <ChevronIcon className="ml-auto h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform group-open:rotate-180" />
      </summary>
      {message && (
        <p className="mt-3 break-words whitespace-pre-wrap">
          <span className="block text-xs font-medium text-fg-muted">
            {t("chat.approval.yourAnswer")}
          </span>
          {message}
        </p>
      )}
      {children}
    </details>
  );
}
