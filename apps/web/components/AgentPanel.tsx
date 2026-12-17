"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  type Agent,
  type LibraryItem,
  type ModelChoice,
  type Provider,
} from "@/lib/api";
import { Avatar } from "./Avatar";
import { AppsIcon, CloseIcon, FileIcon } from "./Icons";
import { ModelSelect } from "./ModelSelect";

type Props = {
  agent: Agent;
  providers: Provider[];
  streaming: boolean;
  uploadTick: number;
  onClose: () => void;
  onRename: (name: string) => Promise<unknown>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onModelChange: (choice: ModelChoice) => void;
  onOpenTools: () => void;
  width: number;
  onResize: (width: number) => void;
};

type Tab = "library" | "edit";
type HintState = { text: string; error: boolean } | null;

const TABS: { key: Tab; label: string }[] = [
  { key: "library", label: "Bibliothek" },
  { key: "edit", label: "Bearbeiten" },
];

export const PANEL_MIN_WIDTH = 280;
export const PANEL_MAX_WIDTH = 720;
export const PANEL_DEFAULT_WIDTH = 320;

const clampWidth = (value: number) =>
  Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, value)));

/** Drag handle on the panel's left edge; also works with arrow keys and resets on double click. */
function ResizeHandle({ width, onResize }: { width: number; onResize: (width: number) => void }) {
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
      aria-label="Panelbreite ändern"
      aria-valuemin={PANEL_MIN_WIDTH}
      aria-valuemax={PANEL_MAX_WIDTH}
      aria-valuenow={width}
      tabIndex={0}
      title="Ziehen zum Ändern der Breite, Doppelklick setzt zurück"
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

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";

export function AgentPanel(props: Props) {
  const { agent, providers, streaming, uploadTick, onClose } = props;
  const [tab, setTab] = useState<Tab>("library");

  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryTick, setLibraryTick] = useState(0);
  const wasStreaming = useRef(streaming);

  const [nameInput, setNameInput] = useState(agent.name);
  const [nameHint, setNameHint] = useState<HintState>(null);
  const [nameSaving, setNameSaving] = useState(false);

  const [avatarHint, setAvatarHint] = useState<HintState>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const avatarPicker = useRef<HTMLInputElement>(null);

  const [instructions, setInstructions] = useState("");
  const [instructionsLoading, setInstructionsLoading] = useState(false);
  const [instructionsSaving, setInstructionsSaving] = useState(false);
  const [instructionsHint, setInstructionsHint] = useState<HintState>(null);

  useEffect(() => {
    setNameInput(agent.name);
  }, [agent.id, agent.name]);

  useEffect(() => {
    setNameHint(null);
    setAvatarHint(null);
    setInstructionsHint(null);
  }, [agent.id]);

  useEffect(() => {
    if (wasStreaming.current && !streaming) setLibraryTick((n) => n + 1);
    wasStreaming.current = streaming;
  }, [streaming]);

  useEffect(() => {
    if (tab !== "library") return;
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
  }, [agent.id, tab, uploadTick, libraryTick]);

  useEffect(() => {
    if (tab !== "edit") return;
    let active = true;
    setInstructionsLoading(true);
    api
      .instructions(agent.id)
      .then((data) => {
        if (!active) return;
        setInstructions(data.content);
        setInstructionsHint(null);
      })
      .catch((error: unknown) => {
        if (active) setInstructionsHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setInstructionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agent.id, tab]);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!nameInput.trim()) {
      setNameHint({ text: "Bitte einen Namen eingeben.", error: true });
      return;
    }
    setNameSaving(true);
    setNameHint(null);
    try {
      await props.onRename(nameInput);
      setNameHint({ text: "Gespeichert.", error: false });
    } catch (error) {
      setNameHint({ text: (error as Error).message, error: true });
    } finally {
      setNameSaving(false);
    }
  }

  async function chooseAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarSaving(true);
    setAvatarHint(null);
    try {
      const blob = await cropToSquarePng(file);
      await props.onUploadAvatar(new File([blob], "avatar.png", { type: "image/png" }));
      setAvatarHint({ text: "Gespeichert.", error: false });
    } catch (error) {
      setAvatarHint({ text: (error as Error).message, error: true });
    } finally {
      setAvatarSaving(false);
    }
  }

  async function removeAvatar() {
    setAvatarSaving(true);
    setAvatarHint(null);
    try {
      await props.onRemoveAvatar();
      setAvatarHint({ text: "Bild entfernt.", error: false });
    } catch (error) {
      setAvatarHint({ text: (error as Error).message, error: true });
    } finally {
      setAvatarSaving(false);
    }
  }

  async function saveInstructions() {
    setInstructionsSaving(true);
    setInstructionsHint(null);
    try {
      await api.saveInstructions(agent.id, instructions);
      setInstructionsHint({ text: "Gespeichert.", error: false });
    } catch (error) {
      setInstructionsHint({ text: (error as Error).message, error: true });
    } finally {
      setInstructionsSaving(false);
    }
  }

  return (
    <aside
      style={{ width: clampWidth(props.width) }}
      className="relative hidden h-full shrink-0 flex-col bg-chrome md:flex"
    >
      <ResizeHandle width={clampWidth(props.width)} onResize={props.onResize} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="Panel schließen"
            title="Panel schließen"
            className="flex h-8 w-8 items-center justify-center rounded-full text-fg-muted hover:bg-hover"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="flex flex-col items-center gap-1 pb-4 text-center">
          <Avatar agent={agent} size="xl" />
          <h2 className="mt-2 text-lg font-semibold">{agent.name}</h2>
          <p className="text-sm text-fg-muted">{agent.template.label}</p>
        </div>
        <div className="mb-4 flex rounded-full bg-card p-1">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              className={`flex-1 rounded-full px-3 py-1.5 text-sm ${
                tab === entry.key
                  ? "bg-active font-medium text-fg"
                  : "text-fg-muted hover:text-fg"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        {tab === "library" && (
          <div>
            {libraryError && (
              <p className="mb-2 text-sm text-red-600 dark:text-red-400">{libraryError}</p>
            )}
            {libraryLoading && library.length === 0 ? (
              <p className="text-sm text-fg-muted">Lädt …</p>
            ) : library.length === 0 ? (
              <p className="text-sm text-fg-muted">
                Noch keine Dateien. Alles, was du teilst oder der Agent erstellt, erscheint hier.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-2">
                {library.map((item) => (
                  <li key={item.path}>
                    <LibraryCard agentId={agent.id} item={item} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === "edit" && (
          <div className="space-y-3">
            <section className="space-y-3 rounded-2xl bg-card p-4">
              <h3 className="text-sm font-medium">Name</h3>
              <form onSubmit={(event) => void saveName(event)} className="flex gap-2">
                <input
                  value={nameInput}
                  onChange={(event) => setNameInput(event.target.value)}
                  maxLength={60}
                  aria-label="Name"
                  className="min-w-0 flex-1 rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted"
                />
                <button type="submit" disabled={nameSaving} className={primaryButton}>
                  {nameSaving ? "Speichert …" : "Speichern"}
                </button>
              </form>
              <StatusText hint={nameHint} />
            </section>

            <section className="space-y-3 rounded-2xl bg-card p-4">
              <h3 className="text-sm font-medium">Bild</h3>
              <div className="flex flex-wrap items-center gap-3">
                <Avatar agent={agent} size="lg" />
                <input
                  ref={avatarPicker}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => void chooseAvatar(event)}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => avatarPicker.current?.click()}
                    disabled={avatarSaving}
                    className={secondaryButton}
                  >
                    {avatarSaving ? "Speichert …" : "Bild wählen"}
                  </button>
                  {agent.avatar_url && (
                    <button
                      type="button"
                      onClick={() => void removeAvatar()}
                      disabled={avatarSaving}
                      className={secondaryButton}
                    >
                      Entfernen
                    </button>
                  )}
                </div>
              </div>
              <p className="text-xs text-fg-muted">Wird quadratisch zugeschnitten (256 × 256 px).</p>
              <StatusText hint={avatarHint} />
            </section>

            <section className="space-y-3 rounded-2xl bg-card p-4">
              <h3 className="text-sm font-medium">Anweisungen (AGENTS.md)</h3>
              <textarea
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={16}
                disabled={instructionsLoading}
                aria-label="Anweisungen (AGENTS.md)"
                spellCheck={false}
                className="w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-xs leading-relaxed outline-none focus:border-fg-muted"
              />
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void saveInstructions()}
                  disabled={instructionsSaving || instructionsLoading}
                  className={primaryButton}
                >
                  {instructionsSaving ? "Speichert …" : "Speichern"}
                </button>
                <StatusText hint={instructionsHint} />
              </div>
            </section>

            <section className="space-y-3 rounded-2xl bg-card p-4">
              <h3 className="text-sm font-medium">Modell</h3>
              <ModelSelect
                value={agent.model}
                providers={providers}
                onChange={(choice) => props.onModelChange(choice)}
                label="Modell"
                variant="field"
                placement="down"
              />
            </section>

            <section className="space-y-3 rounded-2xl bg-card p-4">
              <h3 className="text-sm font-medium">Apps</h3>
              <button
                type="button"
                onClick={props.onOpenTools}
                className={`${secondaryButton} inline-flex items-center gap-2`}
              >
                <AppsIcon className="h-4 w-4" /> Apps verbinden
              </button>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}

function LibraryCard({ agentId, item }: { agentId: string; item: LibraryItem }) {
  const href = api.libraryFileUrl(agentId, item.path);
  const meta = `${formatSize(item.size)} · ${relativeDate(item.modified)}`;
  const badge = item.source === "upload" ? "Hochgeladen" : "Vom Agent";
  const badgeClass =
    "w-fit rounded-full bg-active px-1.5 py-0.5 text-[10px] leading-none text-fg-muted";
  if (item.kind === "image") {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title={item.name}
        className="flex flex-col overflow-hidden rounded-xl border border-stroke bg-card hover:border-fg-muted"
      >
        <img
          src={href}
          alt={item.name}
          loading="lazy"
          className="aspect-square w-full rounded-xl object-cover"
        />
        <span className="flex min-w-0 flex-col gap-1 p-2">
          <span className="truncate text-xs font-medium">{item.name}</span>
          <span className="truncate text-[11px] text-fg-muted">{meta}</span>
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
      className="flex flex-col gap-2 rounded-xl border border-stroke bg-card p-3 hover:border-fg-muted"
    >
      <span className="flex h-16 items-center justify-center rounded-lg bg-active text-fg-muted">
        <FileIcon className="h-7 w-7" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate text-xs font-medium">{item.name}</span>
        <span className="truncate text-[11px] text-fg-muted">{meta}</span>
        <span className={badgeClass}>{badge}</span>
      </span>
    </a>
  );
}

function StatusText({ hint }: { hint: HintState }) {
  if (!hint) return null;
  return (
    <p
      role="status"
      className={`text-xs ${hint.error ? "text-red-600 dark:text-red-400" : "text-fg-muted"}`}
    >
      {hint.text}
    </p>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function relativeDate(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 60) return "gerade eben";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `vor ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `vor ${hours} Std.`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `vor ${days} ${days === 1 ? "Tag" : "Tagen"}`;
  return new Date(time).toLocaleDateString("de-DE");
}

async function cropToSquarePng(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error("Das Bild konnte nicht gelesen werden.");
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Der Browser kann das Bild nicht bearbeiten.");
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Das Bild konnte nicht gespeichert werden."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Das Bild konnte nicht gelesen werden."));
    image.src = url;
  });
}
