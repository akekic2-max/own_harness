"use client";

import { useEffect, useRef, useState } from "react";
import type { ModelChoice, Provider, Upload } from "@/lib/api";
import { useDictation } from "@/lib/dictation/useDictation";
import { useDraft } from "@/lib/drafts";
import { useT } from "@/lib/i18n";
import { usePreferences } from "@/lib/preferences";
import { isSendKey } from "@/lib/sendKey";
import { DictateButton } from "./DictateButton";
import { CloseIcon, PaperclipIcon, PlusIcon, SendIcon, StopIcon } from "./Icons";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";

type Props = {
  /** Unter diesem Namen bleibt die angefangene Nachricht liegen. */
  draftKey: string;
  agentName: string;
  streaming: boolean;
  /** Solange der Verlauf lädt, wird nicht gesendet. Sonst fehlte er danach auf dem Bildschirm. */
  loading: boolean;
  onSend: (text: string, files: Upload[]) => void;
  onStop: () => void;
  onAttach: (file: File) => Promise<Upload>;
  model: ModelChoice;
  providers: Provider[];
  /** Only the owner chooses the model of a bot. */
  canChangeModel: boolean;
  onModelChange: (choice: ModelChoice) => void;
};

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Eingabefeld des Chats mit Anhängen, Modellwahl und Senden. Das Gegenstück für Gruppen ist
 * GroupComposer.
 */
export function Composer(props: Props) {
  const { agentName, streaming, onSend, onStop } = props;
  const { prefs } = usePreferences();
  const { t } = useT();
  const { draft, change, setText } = useDraft(props.draftKey);
  const { text, files, uploading } = draft;
  const [uploadError, setUploadError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const dictation = useDictation(setText, input);

  // Das Feld wächst mit dem Text, bis zu einer festen Höhe.
  useEffect(() => {
    const box = input.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`;
  }, [text]);

  // Nach dem Wechsel zu einem anderen Bot oder Tab kann man gleich schreiben.
  useEffect(() => {
    input.current?.focus();
  }, []);

  function submit() {
    const trimmed = text.trim();
    if (!trimmed || streaming || uploading || props.loading) return;
    onSend(trimmed, files);
    change(() => ({ text: "", files: [] }));
  }

  // Ein alter Upload-Fehler würde sonst die Hinweise zum Diktat verdecken.
  function dictate() {
    setUploadError(null);
    void dictation.toggle();
  }

  // Je nach Einstellung sendet Enter oder Strg+Enter. Escape stoppt die Antwort.
  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (isSendKey(event, prefs.sendKey)) {
      event.preventDefault();
      submit();
    }
    if (event.key === "Escape" && streaming) onStop();
  }

  // Dateien werden gleich beim Anhängen hochgeladen. Eine fehlerhafte hält die anderen nicht auf.
  async function addFiles(list: FileList | null) {
    setUploadError(null);
    for (const file of Array.from(list ?? [])) {
      if (file.size > MAX_BYTES) {
        setUploadError(t("chat.upload.tooLarge", { name: file.name }));
        continue;
      }
      change((now) => ({ uploading: now.uploading + 1 }));
      try {
        const saved = await props.onAttach(file);
        change((now) => ({ files: [...now.files, saved] }));
      } catch (error) {
        setUploadError(`${file.name}: ${(error as Error).message}`);
      } finally {
        change((now) => ({ uploading: now.uploading - 1 }));
      }
    }
    if (picker.current) picker.current.value = "";
  }

  const hint =
    prefs.sendKey === "enter"
      ? t("chat.hint.sendEnter")
      : t("chat.hint.sendCtrlEnter");

  return (
    <div className="mx-auto w-full max-w-(--chat-width) px-3 pb-[max(0.75rem,var(--bottom-gap,0px))] md:px-5">
      <div
        className="rounded-3xl surface p-2.5 ring-stroke-strong focus-within:ring-1"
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
                className="flex items-center gap-1.5 rounded-lg bg-card py-1 pr-1 pl-2 text-xs font-medium"
              >
                <PaperclipIcon className="h-3 w-3" />
                <span className="max-w-48 truncate">{file.name}</span>
                <button
                  onClick={() =>
                    change((now) => ({ files: now.files.filter((f) => f.path !== file.path) }))
                  }
                  aria-label={t("chat.upload.remove", { name: file.name })}
                  className="rounded p-0.5 hover:bg-hover"
                >
                  <CloseIcon className="h-3 w-3" />
                </button>
              </li>
            ))}
            {uploading > 0 && (
              <li className="py-1 text-xs text-fg-muted">{t("chat.upload.uploading")}</li>
            )}
          </ul>
        )}
        <textarea
          ref={input}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={t("chat.placeholderTo", { name: agentName })}
          aria-label={t("chat.placeholderTo", { name: agentName })}
          className="max-h-60 w-full resize-none bg-transparent px-2.5 pt-1.5 pb-2 text-base outline-none placeholder:text-fg-subtle"
        />
        <div className="flex items-center gap-1.5">
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            onChange={(event) => void addFiles(event.target.files)}
          />
          <button
            onClick={() => picker.current?.click()}
            aria-label={t("chat.attachFile")}
            title={t("chat.attachFile")}
            className="flex h-10 w-10 items-center justify-center rounded-full text-fg-muted hover:bg-hover hover:text-fg [&>svg]:size-5"
          >
            <PaperclipIcon className="max-md:hidden" />
            <PlusIcon className="md:hidden" />
          </button>
          <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5">
            <div className="flex min-w-0 items-center gap-0.5">
              {props.canChangeModel && (
                <>
                  <ModelSelect
                    value={props.model}
                    providers={props.providers}
                    onChange={props.onModelChange}
                    label={t("chat.chooseModel")}
                    variant="pill"
                    placement="up"
                  />
                  <EffortSelect
                    value={props.model}
                    providers={props.providers}
                    onChange={props.onModelChange}
                  />
                </>
              )}
            </div>
          </div>
          <DictateButton status={dictation.status} onClick={dictate} />
          {streaming ? (
            <RoundButton label={t("chat.stop")} onClick={onStop}>
              <StopIcon />
            </RoundButton>
          ) : (
            <RoundButton
              label={t("chat.send")}
              onClick={submit}
              disabled={!text.trim() || uploading > 0}
            >
              <SendIcon />
            </RoundButton>
          )}
        </div>
      </div>
      <ComposerHint text={uploadError ?? dictation.notice} keys={hint} />
    </div>
  );
}

/** Was gerade zu melden ist, sonst am Computer die Tasten. Auf dem Handy gibt es keine. */
export function ComposerHint({ text, keys }: { text: string | null; keys: string }) {
  return (
    <p className={`mt-2 text-center text-xs text-fg-subtle ${text ? "" : "max-md:hidden"}`}>{text ?? keys}</p>
  );
}

/** Runder Knopf für Senden und Stoppen. */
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
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg hover:opacity-90 active:scale-95 disabled:bg-active disabled:text-fg-subtle [&>svg]:size-5"
    >
      {props.children}
    </button>
  );
}
