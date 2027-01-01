"use client";

import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { MenuIcon } from "./Icons";
import { iconButton } from "./ui";

/**
 * Kopf eines Chats: wer hier schreibt und rechts die Knöpfe. Ein Klick auf den Namen öffnet, was es zum Bot
 * oder zur Gruppe einzustellen gibt. Auf dem Handy führt der Knopf links zum Menü.
 */
export function ChatHeader(props: {
  figure: ReactNode;
  title: string;
  text: string;
  openLabel: string;
  onOpen: () => void;
  /** Ob schon zu sehen ist, was der Klick öffnet und wieder schließt. */
  opened?: boolean;
  onOpenMenu: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-20 shrink-0 items-center gap-1 py-3 pr-5 pl-2 md:pl-3">
      <MenuButton onClick={props.onOpenMenu} />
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

/** Öffnet auf dem Handy das Menü. In breiten Fenstern steht es immer links. */
export function MenuButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <button
      type="button"
      aria-label={t("common.menu.open")}
      onClick={onClick}
      className={`md:hidden ${iconButton}`}
    >
      <MenuIcon className="h-5 w-5" />
    </button>
  );
}
