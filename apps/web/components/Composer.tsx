"use client";

import { useEffect, useRef, useState } from "react";
import type { ModelChoice, Provider, Upload } from "@/lib/api";
import { usePreferences } from "@/lib/preferences";
import { CloseIcon, PaperclipIcon, SendIcon, StopIcon } from "./Icons";
import { ModelSelect } from "./SettingsDialog";

type Props = {
  agentName: string;
  streaming: boolean;
  onSend: (text: string, files: Upload[]) => void;
  onStop: () => void;
  onAttach: (file: File) => Promise<Upload>;
  model: ModelChoice;
  providers: Provider[];
  onModelChange: (choice: ModelChoice) => void;
};

const MAX_BYTES = 10 * 1024 * 1024;

export function Composer(props: Props) {
  const { agentName, streaming, onSend, onStop } = props;
  const { prefs } = usePreferences();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Upload[]>([]);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`;
  }, [text]);

  useEffect(() => {
    input.current?.focus();
    setFiles([]);
  }, [agentName]);

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming || uploading) return;
    onSend(trimmed, files);
    setText("");
    setFiles([]);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      const ctrl = event.ctrlKey || event.metaKey;
      if (prefs.sendKey === "enter" || ctrl) {
        event.preventDefault();
        submit();
      }
    }
    if (event.key === "Escape" && streaming) onStop();
  }

  async function addFiles(list: FileList | null) {
    setUploadError(null);
    for (const file of Array.from(list ?? [])) {
      if (file.size > MAX_BYTES) {
        setUploadError(`${file.name} ist größer als 10 MB.`);
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const saved = await props.onAttach(file);
        setFiles((current) => [...current, saved]);
      } catch (error) {
        setUploadError(`${file.name}: ${(error as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (picker.current) picker.current.value = "";
  }

  const hint =
    prefs.sendKey === "enter"
      ? "Enter zum Senden, Umschalt + Enter für eine neue Zeile"
      : "Strg + Enter zum Senden, Enter für eine neue Zeile";

  return (
    <div className="mx-auto w-full max-w-(--chat-width) px-4 pb-4">
      <div
        className="rounded-3xl border border-neutral-200 bg-white p-2 shadow-sm focus-within:border-neutral-400 dark:border-neutral-800 dark:bg-neutral-900 dark:focus-within:border-neutral-600"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void addFiles(event.dataTransfer.files);
        }}
      >
        {(files.length > 0 || uploading > 0) && (
          <ul className="flex flex-wrap gap-2 px-2 pt-1 pb-2">
            {files.map((file) => (
              <li
                key={file.path}
                className="flex items-center gap-1 rounded-lg bg-neutral-100 py-1 pr-1 pl-2 text-xs dark:bg-neutral-800"
              >
                <PaperclipIcon className="h-3 w-3" />
                <span className="max-w-48 truncate">{file.name}</span>
                <button
                  onClick={() => setFiles((current) => current.filter((f) => f.path !== file.path))}
                  aria-label={`${file.name} entfernen`}
                  className="rounded p-0.5 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                >
                  <CloseIcon className="h-3 w-3" />
                </button>
              </li>
            ))}
            {uploading > 0 && <li className="py-1 text-xs text-neutral-500">Lädt hoch …</li>}
          </ul>
        )}
        <textarea
          ref={input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={`Nachricht an ${agentName}`}
          aria-label={`Nachricht an ${agentName}`}
          className="max-h-60 w-full resize-none bg-transparent px-2 py-2 outline-none placeholder:text-neutral-400"
        />
        <div className="flex items-center gap-2">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => void addFiles(event.target.files)}
          />
          <button
            onClick={() => picker.current?.click()}
            aria-label="Datei anhängen"
            title="Datei anhängen"
            className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <PaperclipIcon />
          </button>
          <div className="ml-auto min-w-0">
            <ModelSelect
              value={props.model}
              providers={props.providers}
              onChange={props.onModelChange}
              label="Modell wählen"
              className="max-w-full cursor-pointer rounded-full bg-transparent px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            />
          </div>
          {streaming ? (
            <RoundButton label="Antwort stoppen" onClick={onStop}>
              <StopIcon />
            </RoundButton>
          ) : (
            <RoundButton label="Senden" onClick={submit} disabled={!text.trim() || uploading > 0}>
              <SendIcon />
            </RoundButton>
          )}
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-neutral-400">{uploadError ?? hint}</p>
    </div>
  );
}

function RoundButton(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-white disabled:bg-neutral-300 dark:bg-white dark:text-neutral-900 dark:disabled:bg-neutral-700"
    >
      {props.children}
    </button>
  );
}
