"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { FileIcon } from "../Icons";
import { Markdown } from "../Markdown";

const TEXT_FILE = /\.(?:md|txt)$/i;
const chip =
  "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-stroke bg-pane px-2.5 py-1 text-sm font-medium hover:border-stroke-strong hover:bg-hover";

export type ResultFile = { name: string; url: string };

/** Links to finished files. Texts open right here, other files in a new tab. */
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

  if (files.length === 0) return null;
  return (
    <div className="mt-2.5">
      <div className="flex flex-wrap gap-2">
        {files.map((file) => {
          const label = (
            <>
              <FileIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{file.name}</span>
            </>
          );
          return TEXT_FILE.test(file.name) ? (
            <button key={file.url} type="button" onClick={() => void show(file)} className={chip}>
              {label}
            </button>
          ) : (
            <a
              key={file.url}
              href={file.url}
              target="_blank"
              rel="noreferrer"
              className={chip}
            >
              {label}
            </a>
          );
        })}
      </div>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {t("goals.file.error")}
        </p>
      )}
      {open && (
        <div className="mt-3 rounded-xl border border-stroke bg-pane p-4">
          <div className="mb-3 flex items-center justify-between gap-3 text-xs text-fg-muted">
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
