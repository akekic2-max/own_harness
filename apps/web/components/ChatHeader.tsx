"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { BackIcon } from "./Icons";
import { iconButton } from "./ui";

/**
 * Kopf eines Chats auf dem Handy. Am Computer stehen Name und Knöpfe in der Zeile mit den Tabs, die es hier
 * nicht gibt. Er zeigt, wer hier schreibt und rechts die Knöpfe. Ein Klick auf den Namen öffnet, was es zum Bot
 * oder zur Gruppe einzustellen gibt. Der Pfeil führt links zurück zur Liste.
 */
export function ChatHeader(props: {
  figure: ReactNode;
  title: string;
  text: string;
  openLabel: string;
  onOpen: () => void;
  /** Ob schon zu sehen ist, was der Klick öffnet und wieder schließt. */
  opened?: boolean;
  onBack: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex shrink-0 items-center gap-1 py-2 pr-3 pl-1 md:hidden">
      <PhoneBackButton onClick={props.onBack} />
      <button
        type="button"
        onClick={props.onOpen}
        aria-label={props.openLabel}
        aria-expanded={props.opened}
        title={props.openLabel}
        className="flex min-w-0 items-center gap-3.5 rounded-2xl px-2 py-1 text-left hover:bg-hover"
      >
        {props.figure}
        <span className="min-w-0">
          <span className="block truncate text-lg leading-tight font-semibold">{props.title}</span>
          <span className="block truncate text-sm text-fg-muted">{props.text}</span>
        </span>
      </button>
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-2">{props.children}</div>
    </header>
  );
}

/** Führt auf dem Handy eine Ansicht zurück. In breiten Fenstern steht alles nebeneinander. */
export function PhoneBackButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <button type="button" aria-label={t("common.back")} onClick={onClick} className={`md:hidden ${iconButton}`}>
      <BackIcon className="h-6 w-6" />
    </button>
  );
}
