"use client";

import { useEffect, useRef, useState } from "react";
import { api, type Agent, type LibraryItem } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Avatar } from "./Avatar";
import { EmptyHint } from "./EmptyHint";
import { CloseIcon, FileIcon, PencilIcon } from "./Icons";
import { panelCloseButton } from "./ui";

type TFn = ReturnType<typeof useT>["t"];

type Props = {
  agent: Agent;
  streaming: boolean;
  uploadTick: number;
  onClose: () => void;
  onOpenWindow: () => void;
  width: number;
  onResize: (width: number) => void;
};

export const PANEL_MIN_WIDTH = 280;
export const PANEL_MAX_WIDTH = 720;
export const PANEL_DEFAULT_WIDTH = 320;

const clampWidth = (value: number) =>
  Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, value)));

/** Drag handle on the panel's left edge; also works with arrow keys and resets on double click. */
export function ResizeHandle({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const { t } = useT();
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    setDragging(true);
    const onMove = (move: PointerEvent) => onResize(clampWidth(startWidth + startX - move.clientX));
    const onUp = () => {
      setDragging(false);
      document.body.style.removeProperty("cursor");
      document.body.style.removeProperty("user-select");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("agent.panel.resizeAria")}
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title={t("agent.panel.resizeTitle")}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onResize(PANEL_DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onResize(clampWidth(width + (event.key === "ArrowLeft" ? 24 : -24)));
        }
      }}
      className="group absolute inset-y-0 left-0 z-10 w-2 -translate-x-1/2 cursor-col-resize outline-none"
    >
      <div
        className={`mx-auto h-full w-0.5 rounded-full transition-colors group-hover:bg-accent group-focus-visible:bg-accent ${
          dragging ? "bg-accent" : "bg-transparent"
        }`}
      />
    </div>
  );
}

/** Leiste rechts neben dem Chat mit der Bibliothek des Bots. */
export function AgentPanel(props: Props) {
  const { agent, streaming, uploadTick, onClose } = props;
  const { t } = useT();

  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryTick, setLibraryTick] = useState(0);
  const wasStreaming = useRef(streaming);

  // Nach jeder Antwort neu laden, denn der Bot kann dabei Dateien erstellt haben.
  useEffect(() => {
    if (wasStreaming.current && !streaming) setLibraryTick((n) => n + 1);
    wasStreaming.current = streaming;
  }, [streaming]);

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
  }, [agent.id, uploadTick, libraryTick]);

  return (
    <aside
      style={{ width: clampWidth(props.width), minWidth: PANEL_MIN_WIDTH }}
      className="relative hidden h-full flex-col border-l border-stroke bg-chrome md:flex"
    >
      <ResizeHandle width={clampWidth(props.width)} onResize={props.onResize} />
      {/* Steht über dem scrollenden Teil, damit der Knopf neben den Fensterknöpfen stehen bleibt. */}
      <div className="flex justify-end pt-(--round-button-top) pr-(--round-button-right)">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("agent.panel.close")}
          title={t("agent.panel.close")}
          className={panelCloseButton}
        >
          <CloseIcon />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-4">
        <div className="flex flex-col items-center gap-1 pb-5 text-center">
          <Avatar agent={agent} size="xl" />
          <h2 className="mt-3 text-lg font-semibold">{agent.name}</h2>
          <p className="text-sm text-fg-muted">{agent.template.label}</p>
        </div>

        <div className="mx-auto mb-5 flex w-fit justify-center gap-0.5 rounded-full border border-stroke bg-card p-0.5">
          <button
            type="button"
            aria-pressed="true"
            className="inline-flex items-center gap-1.5 rounded-full bg-active px-3 py-1 text-sm font-medium shadow-control"
          >
            <FileIcon className="h-3.5 w-3.5" />
            {t("agent.panel.library")}
          </button>
          <button
            type="button"
            onClick={props.onOpenWindow}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium text-fg-muted hover:text-fg"
          >
            <PencilIcon className="h-3.5 w-3.5" />
            {t("agent.common.edit")}
          </button>
        </div>

        <section aria-label={t("agent.panel.library")}>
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
            <ul className="stagger grid grid-cols-2 gap-2.5">
              {library.map((item) => (
                <li key={item.path}>
                  <LibraryCard agentId={agent.id} item={item} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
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
        className="flex flex-col overflow-hidden rounded-xl surface"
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
      className="flex flex-col gap-2 rounded-xl surface p-3"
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
