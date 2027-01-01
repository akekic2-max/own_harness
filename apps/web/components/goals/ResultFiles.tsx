"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { fileParts } from "@/lib/files";
import { useT } from "@/lib/i18n";
import { FileIcon } from "../Icons";
import { Markdown } from "../Markdown";
import { iconBox, listRow } from "../ui";

const TEXT_FILE = /\.(?:md|txt)$/i;
const row = `${listRow} w-[calc(100%+1.75rem)] hover:bg-hover`;

export type ResultFile = { name: string; url: string };

/** Fertige Dateien als Zeilen. Texte öffnen sich gleich hier, andere Dateien in einem neuen Tab. */
export function ResultFiles({ files }: { files: ResultFile[] }) {
  const { t } = useT();
  const [open, setOpen] = useState<{ name: string; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  async function show({ name, url }: ResultFile) {
    setFailed(false);
    try {
      setOpen({ name, text: await api.fileText(url) });
    } catch {
      setFailed(true);
    }
  }

  return (
    <div>
      <ul>
        {files.map((file) => (
          <li key={file.url}>
            {TEXT_FILE.test(file.name) ? (
              <button type="button" onClick={() => void show(file)} className={row}>
                <FileLine name={file.name} />
              </button>
            ) : (
              <a href={file.url} target="_blank" rel="noreferrer" className={row}>
                <FileLine name={file.name} />
              </a>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t("goals.file.error")}
        </p>
      )}
      {open && (
        <div className="surface mt-3 rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between gap-3 text-sm text-fg-muted">
            <span className="truncate">{open.name}</span>
            <button type="button" onClick={() => setOpen(null)} className="hover:text-fg">
              {t("goals.file.close")}
            </button>
          </div>
          <div className="max-h-[28rem] overflow-y-auto">
            <Markdown text={open.text} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Symbol, Titel ohne Endung und darunter die Art der Datei. */
function FileLine({ name }: { name: string }) {
  const { title, type } = fileParts(name);
  return (
    <>
      <span className={iconBox}>
        <FileIcon />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-row font-semibold">{title}</span>
        <span className="block text-base text-fg-muted">{type}</span>
      </span>
    </>
  );
}
