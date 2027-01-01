"use client";

import { useEffect, useState } from "react";
import { api, type Agent, type LibraryItem } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EmptyHint } from "./EmptyHint";
import { CloseIcon, FileIcon } from "./Icons";
import { PANEL_SIZE, PaneHeader, SidePane } from "./SidePane";
import { iconButton } from "./ui";

type TFn = ReturnType<typeof useT>["t"];

type Props = {
  agent: Agent;
  /** Lädt die Bibliothek neu, sobald sich der Wert ändert. */
  libraryTick: number;
  onClose: () => void;
  width: number;
  onResize: (width: number) => void;
};

/** Leiste rechts neben dem Chat mit der Bibliothek des Bots. */
export function AgentPanel(props: Props) {
  const { agent, libraryTick, onClose } = props;
  const { t } = useT();

  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLibraryLoading(true);
    api
      .library(agent.id)
      .then((items) => {
        if (!active) return;
        setLibrary(items);
        setLibraryError(null);
      })
      .catch((error: unknown) => {
        if (active) setLibraryError((error as Error).message);
      })
      .finally(() => {
        if (active) setLibraryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agent.id, libraryTick]);

  return (
    <SidePane
      label={t("agent.panel.library")}
      size={PANEL_SIZE}
      width={props.width}
      onResize={props.onResize}
      className="max-md:hidden"
    >
      <PaneHeader title={t("agent.panel.library")} text={agent.name}>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("agent.panel.close")}
          title={t("agent.panel.close")}
          className={iconButton}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </PaneHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-6">
          {libraryError && (
            <p className="mb-2 text-sm text-danger">{libraryError}</p>
          )}
          {libraryLoading && library.length === 0 ? (
            <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>
          ) : library.length === 0 ? (
            <EmptyHint
              title={t("agent.panel.empty.title")}
              text={t("agent.panel.empty.text", { name: agent.name })}
            />
          ) : (
            <ul className="stagger grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
              {library.map((item) => (
                <li key={item.path}>
                  <LibraryCard agentId={agent.id} item={item} />
                </li>
              ))}
            </ul>
          )}
      </div>
    </SidePane>
  );
}

/** Eine Datei der Bibliothek: Bilder als Vorschau, alles andere mit Symbol und Namen. */
function LibraryCard({ agentId, item }: { agentId: string; item: LibraryItem }) {
  const { t, locale } = useT();
  const href = api.libraryFileUrl(agentId, item.path);
  const meta = `${formatSize(item.size, locale)} · ${relativeDate(item.modified, t, locale)}`;
  const badge = item.source === "upload" ? t("agent.panel.uploaded") : t("agent.panel.fromAgent");
  const badgeClass =
    "w-fit rounded-full bg-active px-1.5 py-0.5 text-2xs leading-none text-fg-muted";
  if (item.kind === "image") {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={item.name}
        className="flex flex-col overflow-hidden rounded-2xl bg-sheet hover:bg-hover"
      >
        <img
          src={href}
          alt={item.name}
          loading="lazy"
          className="aspect-square w-full object-cover"
        />
        <span className="flex min-w-0 flex-col gap-1 p-2">
          <span className="truncate text-xs font-medium">{item.name}</span>
          <span className="truncate text-2xs text-fg-subtle">{meta}</span>
          <span className={badgeClass}>{badge}</span>
        </span>
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title={item.name}
      className="flex flex-col gap-2 rounded-2xl bg-sheet hover:bg-hover p-3"
    >
      <span className="flex h-16 items-center justify-center rounded-lg bg-active text-fg-muted">
        <FileIcon className="h-7 w-7" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-xs font-medium">{item.name}</span>
        <span className="truncate text-2xs text-fg-subtle">{meta}</span>
        <span className={badgeClass}>{badge}</span>
      </span>
    </a>
  );
}

function formatSize(bytes: number, locale: string): string {
  if (bytes < 1024) return `${bytes} B`;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes < 1024 * 1024) return `${number.format(bytes / 1024)} KB`;
  return `${number.format(bytes / (1024 * 1024))} MB`;
}

/** Wie lange etwas her ist, z. B. „vor 5 Min.“. Ab einer Woche steht das Datum da. */
function relativeDate(iso: string, t: TFn, locale: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 60) return t("agent.panel.justNow");
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t("agent.panel.minutesAgo", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("agent.panel.hoursAgo", { n: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return days === 1 ? t("agent.panel.oneDayAgo") : t("agent.panel.daysAgo", { n: days });
  }
  return new Date(time).toLocaleDateString(locale);
}
