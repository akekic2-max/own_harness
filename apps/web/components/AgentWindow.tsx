"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  API_URL,
  type Agent,
  type Connection,
  type ModelChoice,
  type Provider,
  type Skill,
} from "@/lib/api";
import { Avatar } from "./Avatar";
import { ChevronIcon, CloseIcon, LockIcon, PlugIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { AppIcon } from "./ToolsView";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";

type Props = {
  agent: Agent;
  providers: Provider[];
  onClose: () => void;
  onRename: (name: string) => Promise<unknown>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onModelChange: (choice: ModelChoice) => void;
  onOpenTools: () => void;
  onOpenKnowledge: () => void;
  onDelete: () => Promise<unknown>;
};

type Tab = "general" | "instructions" | "memory" | "skills";
type HintState = { text: string; error: boolean } | null;

const TABS: { key: Tab; label: string }[] = [
  { key: "general", label: "Allgemein" },
  { key: "instructions", label: "Anweisungen" },
  { key: "memory", label: "Gedächtnis" },
  { key: "skills", label: "Skills" },
];

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";
const dangerButton =
  "shrink-0 rounded-lg border border-red-600/40 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-600/10 disabled:opacity-50 dark:text-red-400";

export function AgentWindow(props: Props) {
  const { agent, providers, onClose } = props;
  const [tab, setTab] = useState<Tab>("general");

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

  const [memory, setMemory] = useState("");
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [memoryClearing, setMemoryClearing] = useState(false);
  const [memoryHint, setMemoryHint] = useState<HintState>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteHint, setDeleteHint] = useState<HintState>(null);

  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    setNameInput(agent.name);
  }, [agent.id, agent.name]);

  useEffect(() => {
    setNameHint(null);
    setAvatarHint(null);
    setInstructionsHint(null);
    setMemoryHint(null);
    setDeleteHint(null);
    setDeleting(false);
  }, [agent.id]);

  useEffect(() => {
    if (tab !== "instructions") return;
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

  useEffect(() => {
    if (tab !== "memory") return;
    let active = true;
    setMemoryLoading(true);
    api
      .memory(agent.id)
      .then((data) => {
        if (!active) return;
        setMemory(data.content);
        setMemoryHint(null);
      })
      .catch((error: unknown) => {
        if (active) setMemoryHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setMemoryLoading(false);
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

  async function saveMemory() {
    setMemorySaving(true);
    setMemoryHint(null);
    try {
      await api.saveMemory(agent.id, memory);
      setMemoryHint({ text: "Gespeichert.", error: false });
    } catch (error) {
      setMemoryHint({ text: (error as Error).message, error: true });
    } finally {
      setMemorySaving(false);
    }
  }

  async function clearMemory() {
    if (!window.confirm(`Gedächtnis über ${agent.owner} leeren?`)) return;
    setMemoryClearing(true);
    setMemoryHint(null);
    try {
      await api.clearMemory(agent.id);
      const data = await api.memory(agent.id);
      setMemory(data.content);
      setMemoryHint({ text: "Geleert.", error: false });
    } catch (error) {
      setMemoryHint({ text: (error as Error).message, error: true });
    } finally {
      setMemoryClearing(false);
    }
  }

  async function removeAgent() {
    if (!window.confirm(`Bot „${agent.name}“ mit allen Chats und Dateien löschen?`)) return;
    setDeleting(true);
    setDeleteHint(null);
    try {
      await props.onDelete();
      onClose();
    } catch (error) {
      setDeleteHint({ text: (error as Error).message, error: true });
      setDeleting(false);
    }
  }

  const bannerGradient = `linear-gradient(120deg, color-mix(in srgb, ${agent.template.color} 55%, black) 0%, color-mix(in srgb, ${agent.template.color} 25%, black) 60%, color-mix(in srgb, ${agent.template.color} 40%, black) 100%)`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Agent bearbeiten"
      className="fixed inset-0 z-40 overflow-y-auto bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label="Schließen"
          title="Schließen"
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-chrome/70 text-fg hover:bg-chrome"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="relative z-10 mx-auto w-full max-w-[56rem] px-6 pb-16">
        <div className="-mt-8 w-fit rounded-full ring-4 ring-chrome">
          <Avatar agent={agent} size="xl" />
        </div>
        <h1 className="mt-3 text-2xl font-semibold">{agent.name}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-fg-muted">
          <LockIcon className="h-3.5 w-3.5" />
          Nur für dich
        </p>

        <div className="mt-6 flex items-center gap-1">
          {TABS.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              className={`rounded-full px-3 py-1 text-sm ${
                tab === entry.key ? "bg-active text-fg" : "text-fg-muted hover:text-fg"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="mt-6 space-y-6">
          {tab === "general" && (
            <>
              <Section label="Name">
                <div className="space-y-2">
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
                </div>
              </Section>

              <Section label="Bild">
                <div className="space-y-3">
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
                  <p className="text-xs text-fg-muted">
                    Wird quadratisch zugeschnitten (256 × 256 px).
                  </p>
                  <StatusText hint={avatarHint} />
                </div>
              </Section>

              <Section label="Modell">
                <div className="flex flex-wrap items-center gap-2">
                  <ModelSelect
                    value={agent.model}
                    providers={providers}
                    onChange={(choice) => props.onModelChange(choice)}
                    label="Modell"
                    variant="field"
                    placement="down"
                  />
                  <EffortSelect
                    value={agent.model}
                    providers={providers}
                    onChange={(choice) => props.onModelChange(choice)}
                    variant="field"
                    placement="down"
                  />
                </div>
              </Section>

              <Section
                label="Apps"
                action={
                  <button
                    type="button"
                    onClick={() => {
                      props.onOpenTools();
                      onClose();
                    }}
                    className="text-sm text-fg-muted hover:text-fg"
                  >
                    Apps verbinden
                  </button>
                }
              >
                <ConnectedApps agentId={agent.id} />
              </Section>

              <Section
                label="Unternehmenswissen"
                action={
                  <button
                    type="button"
                    onClick={() => {
                      props.onOpenKnowledge();
                      onClose();
                    }}
                    className="text-sm font-medium text-accent hover:underline"
                  >
                    Wissen öffnen
                  </button>
                }
              >
                <p className="text-sm text-fg-muted">
                  Dieser Agent nutzt die Unternehmensregeln und Dokumente.
                </p>
              </Section>

              {agent.custom && (
                <Section label="Bot löschen">
                  <div className="space-y-3">
                    <p className="text-sm text-fg-muted">
                      Löscht diesen Bot mit allen Chats und Dateien. Das lässt sich nicht
                      rückgängig machen.
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void removeAgent()}
                        disabled={deleting}
                        className={dangerButton}
                      >
                        {deleting ? "Löscht …" : "Bot löschen"}
                      </button>
                      <StatusText hint={deleteHint} />
                    </div>
                  </div>
                </Section>
              )}
            </>
          )}

          {tab === "skills" && <SkillsTab agentId={agent.id} />}

          {tab === "instructions" && (
            <Section label="Anweisungen (AGENTS.md)">
              <div className="space-y-3">
                <p className="text-sm text-fg-muted">
                  Wer der Agent ist und wie er arbeitet. Der Agent liest das bei jedem Gespräch,
                  kann es aber nicht verändern.
                </p>
                <textarea
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  rows={16}
                  disabled={instructionsLoading}
                  aria-label="Anweisungen (AGENTS.md)"
                  spellCheck={false}
                  className="min-h-[50vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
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
              </div>
            </Section>
          )}

          {tab === "memory" && (
            <Section label={`Gedächtnis über ${agent.owner}`}>
              <div className="space-y-3">
                <p className="text-sm text-fg-muted">
                  Was die Agents über dich gelernt haben (gilt für alle deine Agents).
                </p>
                <textarea
                  value={memory}
                  onChange={(event) => setMemory(event.target.value)}
                  rows={14}
                  disabled={memoryLoading}
                  aria-label={`Gedächtnis über ${agent.owner}`}
                  spellCheck={false}
                  className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
                />
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void saveMemory()}
                    disabled={memorySaving || memoryLoading || memoryClearing}
                    className={primaryButton}
                  >
                    {memorySaving ? "Speichert …" : "Speichern"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void clearMemory()}
                    disabled={memoryClearing || memoryLoading || memorySaving}
                    className={secondaryButton}
                  >
                    {memoryClearing ? "Leert …" : "Leeren"}
                  </button>
                  <StatusText hint={memoryHint} />
                </div>
              </div>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lists the agent's Deep Agents skills (`skills/<name>/SKILL.md`), expandable to the full text. */
function SkillsTab({ agentId }: { agentId: string }) {
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setSkills(null);
    setError(null);
    api
      .skills(agentId)
      .then((list) => active && setSkills(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId]);

  return (
    <Section label="Skills">
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">
          Arbeitsabläufe, die der Agent bei Bedarf lädt. Sie liegen im Ordner skills/ des Agents.
        </p>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {!skills && !error && <p className="text-sm text-fg-muted">Lädt …</p>}
        {skills?.length === 0 && <p className="text-sm text-fg-muted">Noch keine Skills.</p>}
        {skills && skills.length > 0 && (
          <ul className="divide-y divide-stroke overflow-hidden rounded-xl border border-stroke">
            {skills.map((skill) => {
              const expanded = open === skill.name;
              return (
                <li key={skill.name}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : skill.name)}
                    className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{skill.name}</span>
                      <span className="block text-sm text-fg-muted">{skill.description}</span>
                    </span>
                    <ChevronIcon
                      className={`mt-1 h-4 w-4 shrink-0 text-fg-muted transition-transform ${
                        expanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {expanded && (
                    <div className="border-t border-stroke bg-pane px-4 py-3 text-sm">
                      <Markdown text={skill.content.replace(/^---[\s\S]*?---\s*/, "")} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}

/** Apps (MCP servers) connected to this agent; their tools are loaded on every turn. */
function ConnectedApps({ agentId }: { agentId: string }) {
  const [apps, setApps] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setApps(null);
    setError(null);
    api
      .connections(agentId)
      .then((list) => active && setApps(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId]);

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  if (!apps) return <p className="text-sm text-fg-muted">Lädt …</p>;
  if (apps.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <PlugIcon className="h-4 w-4 shrink-0" />
        Noch keine Apps verbunden.
      </p>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {apps.map((app) => (
        <li
          key={app.key}
          className="flex items-center gap-2 rounded-full border border-stroke bg-pane py-1 pr-3 pl-1 text-sm"
        >
          <span className="[&_img]:h-6 [&_img]:w-6 [&_img]:rounded-full [&_img]:p-0.5 [&>span]:h-6 [&>span]:w-6 [&>span]:rounded-full [&>span]:text-xs">
            <AppIcon name={app.name} src={`${API_URL}/api/tools/${app.key}/icon`} />
          </span>
          {app.name}
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-label="verbunden" />
        </li>
      ))}
    </ul>
  );
}

function Section({
  label,
  action,
  children,
}: {
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm text-fg-muted">{label}</h2>
        {action}
      </div>
      <div className="rounded-2xl border border-stroke bg-card px-4 py-3.5">{children}</div>
    </section>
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
