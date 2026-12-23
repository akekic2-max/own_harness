"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { FileIcon } from "../Icons";
import { Markdown } from "../Markdown";

const TEXT_FILE = /\.(?:md|txt)$/i;
const chip =
  "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-stroke bg-pane px-2.5 py-1 text-sm font-medium hover:border-stroke-strong hover:bg-hover";

/** Links to the files of the last report. Texts open right here, other files in a new tab. */
export function ResultFiles({ agentId, paths }: { agentId: string; paths: string[] }) {
  const { t } = useT();
  const [open, setOpen] = useState<{ path: string; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  async function show(path: string) {
    setFailed(false);
    try {
      setOpen({ path, text: await api.libraryText(agentId, path) });
    } catch {
      setFailed(true);
    }
  }

  if (paths.length === 0) return null;
  return (
    <div className="mt-2.5">
      <div className="flex flex-wrap gap-2">
        {paths.map((path) => {
          const label = (
            <>
              <FileIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{path.split("/").pop()}</span>
            </>
          );
          return TEXT_FILE.test(path) ? (
            <button key={path} type="button" onClick={() => void show(path)} className={chip}>
              {label}
            </button>
          ) : (
            <a
              key={path}
              href={api.libraryFileUrl(agentId, path)}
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
            <span className="truncate">{open.path.split("/").pop()}</span>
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
