"use client";

import { useEffect, useState } from "react";
import { api, type Agent, type LibraryItem } from "@/lib/api";
import { formatMoment } from "@/lib/dates";
import { fileParts } from "@/lib/files";
import { useT } from "@/lib/i18n";
import { Avatar } from "./Avatar";
import { EmptyHint } from "./EmptyHint";
import { CloseIcon, FileIcon } from "./Icons";
import { WORK_SIZE, PaneHeader, SidePane } from "./SidePane";
import { iconBox, iconButton, listRow } from "./ui";
import { formatSize } from "./knowledge/shared";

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
      size={WORK_SIZE}
      width={props.width}
      onResize={props.onResize}
    >
      <PaneHeader
        figure={<Avatar agent={agent} size={46} />}
        title={t("agent.panel.library")}
        text={t("agent.panel.libraryOf", { name: agent.name })}
      >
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
      <div className="min-h-0 flex-1 overflow-y-auto px-3 md:px-6.5">
        <div className="min-h-full rounded-t-[1.375rem] bg-sheet px-4 py-6 shadow-[0_2px_14px_rgb(0_0_0/0.08)] md:px-6">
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
          <Library agentId={agent.id} items={library} />
        )}
        </div>
      </div>
    </SidePane>
  );
}

/** Oben die Bilder zu zweit nebeneinander, darunter alles andere als Liste. */
function Library({ agentId, items }: { agentId: string; items: LibraryItem[] }) {
  const { t, locale } = useT();
  const images = items.filter((item) => item.kind === "image");
  const files = items.filter((item) => item.kind !== "image");
  const origin = (item: LibraryItem) => item.source === "upload" && t("agent.panel.uploaded");
  const link = (item: LibraryItem) => ({
    href: api.libraryFileUrl(agentId, item.path),
    target: "_blank",
    rel: "noreferrer",
    title: `${item.name}, ${formatSize(item.size, locale)}`,
  });
  return (
    <>
      {images.length > 0 && (
        <ul className="stagger grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4.5 gap-y-5">
          {images.map((item) => (
            <li key={item.path}>
              <a {...link(item)} className="block rounded-[0.875rem] hover:opacity-85">
                <img
                  src={api.libraryFileUrl(agentId, item.path)}
                  alt=""
                  loading="lazy"
                  className="h-34.5 w-full rounded-[0.875rem] object-cover"
                />
                <span className="mt-2 block truncate text-md font-semibold">{fileParts(item.name).title}</span>
                <span className="block truncate text-sm text-fg-muted">
                  {[origin(item), formatMoment(item.modified, locale)].filter(Boolean).join(", ")}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {files.length > 0 && (
        <ul className={images.length > 0 ? "mt-2" : ""}>
          {files.map((item) => (
            <li key={item.path}>
              <a {...link(item)} className={`${listRow} hover:bg-hover`}>
                <span className={iconBox}>
                  <FileIcon />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-row font-semibold">{fileParts(item.name).title}</span>
                  <span className="block truncate text-fg-muted">
                    {[fileParts(item.name).type, origin(item), formatMoment(item.modified, locale)]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
