"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  type Agent,
  type Connection,
  type ModelChoice,
  type Provider,
  type Routine,
  type RoutinePatch,
  type RoutinePayload,
  type Skill,
} from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { useT, type MessageKey } from "@/lib/i18n";
import { figureOf, figureText } from "@/lib/creature";
import { Avatar } from "./Avatar";
import { FigurePicker } from "./FigurePicker";
import { ChevronIcon, CloseIcon, LockIcon, PlugIcon, PlusIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { AppIcon } from "./ToolsView";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";
import { windowBanner, windowBannerHeight, windowCloseButton } from "./ui";
import { GoalsView } from "./goals/GoalsView";
import { formatGoalTimestamp } from "./goals/format";

type Props = {
  agent: Agent;
  providers: Provider[];
  onClose: () => void;
  onRename: (name: string) => Promise<unknown>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onFigureChange: (figure: string) => Promise<unknown>;
  onModelChange: (choice: ModelChoice) => void;
  onOpenTools: () => void;
  onOpenKnowledge: () => void;
  onDelete: () => Promise<unknown>;
};

type Tab = "general" | "instructions" | "memory" | "goals" | "routines" | "skills";
type HintState = { text: string; error: boolean } | null;
type TFn = ReturnType<typeof useT>["t"];

/** Reihenfolge der Reiter. Wem der Bot nicht gehört, der sieht nur die Ziele. */
const TABS: { key: Tab; labelKey: MessageKey }[] = [
  { key: "general", labelKey: "agent.tabs.general" },
  { key: "instructions", labelKey: "agent.tabs.instructions" },
  { key: "memory", labelKey: "agent.tabs.memory" },
  { key: "goals", labelKey: "agent.tabs.goals" },
  { key: "routines", labelKey: "agent.tabs.routines" },
  { key: "skills", labelKey: "agent.tabs.skills" },
];

const primaryButton =
  "btn-primary";
const secondaryButton =
  "btn-secondary";
const dangerButton =
  "btn-danger";
const fieldInput =
  "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";
const fieldTextarea =
  "w-full resize-y rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";

/**
 * Fenster mit allem zu einem Bot: Allgemein, Anweisungen, Gedächtnis, Skills, Routinen und Ziele.
 * Skills, Routinen und Ziele laden ihre Daten selbst, den Rest hält dieses Fenster.
 */
export function AgentWindow(props: Props) {
  const { agent, providers, onClose } = props;
  const { t, language } = useT();
  // An einem freigeschalteten Bot arbeitet man mit, ändern darf ihn nur der Besitzer.
  const tabs = agent.owned ? TABS : TABS.filter((entry) => entry.key === "goals");
  const [tab, setTab] = useState<Tab>(tabs[0].key);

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

  // Escape schließt das Fenster, danach liegt der Fokus wieder dort, wo er vorher war.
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

  // Beim Wechsel zu einem anderen Bot verschwinden alte Hinweise.
  useEffect(() => {
    setNameHint(null);
    setAvatarHint(null);
    setInstructionsHint(null);
    setMemoryHint(null);
    setDeleteHint(null);
    setDeleting(false);
  }, [agent.id]);

  // Anweisungen und Gedächtnis werden erst geladen, wenn man ihren Reiter öffnet.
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
  }, [agent.id, tab, language]);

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
  }, [agent.id, tab, language]);

  async function saveName(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!nameInput.trim()) {
      setNameHint({ text: t("agent.general.nameRequired"), error: true });
      return;
    }
    setNameSaving(true);
    setNameHint(null);
    try {
      await props.onRename(nameInput);
      setNameHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setNameHint({ text: (error as Error).message, error: true });
    } finally {
      setNameSaving(false);
    }
  }

  // Das Bild wird vor dem Hochladen quadratisch zugeschnitten und verkleinert.
  async function chooseAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarSaving(true);
    setAvatarHint(null);
    try {
      const blob = await cropToSquarePng(file, t);
      await props.onUploadAvatar(new File([blob], "avatar.png", { type: "image/png" }));
      setAvatarHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setAvatarHint({ text: (error as Error).message, error: true });
    } finally {
      setAvatarSaving(false);
    }
  }

  async function changeFigure(figure: string) {
    setAvatarHint(null);
    try {
      await props.onFigureChange(figure);
    } catch (error) {
      setAvatarHint({ text: (error as Error).message, error: true });
    }
  }

  async function removeAvatar() {
    setAvatarSaving(true);
    setAvatarHint(null);
    try {
      await props.onRemoveAvatar();
      setAvatarHint({ text: t("agent.general.imageRemoved"), error: false });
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
      setInstructionsHint({ text: t("agent.common.saved"), error: false });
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
      setMemoryHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setMemoryHint({ text: (error as Error).message, error: true });
    } finally {
      setMemorySaving(false);
    }
  }

  async function clearMemory() {
    if (!window.confirm(t("agent.memory.clearConfirm", { owner: agent.owner }))) return;
    setMemoryClearing(true);
    setMemoryHint(null);
    try {
      await api.clearMemory(agent.id);
      const data = await api.memory(agent.id);
      setMemory(data.content);
      setMemoryHint({ text: t("agent.memory.cleared"), error: false });
    } catch (error) {
      setMemoryHint({ text: (error as Error).message, error: true });
    } finally {
      setMemoryClearing(false);
    }
  }

  async function removeAgent() {
    if (!window.confirm(t("agent.general.deleteConfirm", { name: agent.name }))) return;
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

  const bannerGradient = windowBanner(agent.template.color);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("agent.window.editLabel")}
      className="fixed inset-0 z-40 animate-fade overflow-y-auto bg-chrome text-fg"
    >
      <div className={`relative ${windowBannerHeight} w-full`} style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label={t("agent.common.close")}
          title={t("agent.common.close")}
          className={windowCloseButton}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="relative z-10 mx-auto w-full max-w-[56rem] px-6 pb-16">
        <div className="-mt-10 w-fit">
          <Avatar agent={agent} size="xl" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold">{agent.name}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-fg-muted">
          <LockIcon className="h-3.5 w-3.5" />
          {t("agent.window.private")}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-1">
          {tabs.map((entry) => (
            <button
              key={entry.key}
              type="button"
              onClick={() => setTab(entry.key)}
              aria-pressed={tab === entry.key}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${
                tab === entry.key ? "bg-active text-fg" : "text-fg-muted hover:bg-hover hover:text-fg"
              }`}
            >
              {t(entry.labelKey)}
            </button>
          ))}
        </div>

        <div className="mt-6 space-y-6">
          {tab === "general" && (
            <>
              <Section label={t("agent.common.name")}>
                <div className="space-y-2">
                  <form onSubmit={(event) => void saveName(event)} className="flex gap-2">
                    <input
                      value={nameInput}
                      onChange={(event) => setNameInput(event.target.value)}
                      maxLength={60}
                      aria-label={t("agent.common.name")}
                      className="min-w-0 flex-1 rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field"
                    />
                    <button type="submit" disabled={nameSaving} className={primaryButton}>
                      {nameSaving ? t("agent.common.saving") : t("agent.common.save")}
                    </button>
                  </form>
                  <StatusText hint={nameHint} />
                </div>
              </Section>

              <Section label={t("agent.general.image")}>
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
                        {avatarSaving ? t("agent.common.saving") : t("agent.general.chooseImage")}
                      </button>
                      {agent.avatar_url && (
                        <button
                          type="button"
                          onClick={() => void removeAvatar()}
                          disabled={avatarSaving}
                          className={secondaryButton}
                        >
                          {t("agent.common.remove")}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-fg-muted">{t("agent.general.imageHint")}</p>
                  {/* Ein eigenes Bild verdeckt die Figur. Der Hinweis zeigt, wie man zur Auswahl kommt. */}
                  {agent.avatar_url ? (
                    <p className="text-xs text-fg-muted">{t("agent.figure.hidden")}</p>
                  ) : (
                    <FigurePicker
                      figure={figureOf(agent)}
                      color={agent.template.color}
                      onChange={(figure) => void changeFigure(figureText(figure))}
                    />
                  )}
                  <StatusText hint={avatarHint} />
                </div>
              </Section>

              <Section label={t("agent.common.model")}>
                <div className="flex flex-wrap items-center gap-2">
                  <ModelSelect
                    value={agent.model}
                    providers={providers}
                    onChange={(choice) => props.onModelChange(choice)}
                    label={t("agent.common.model")}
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
                label={t("agent.general.apps")}
                action={
                  <button
                    type="button"
                    onClick={() => {
                      props.onOpenTools();
                      onClose();
                    }}
                    className="text-sm font-medium text-accent hover:underline"
                  >
                    {t("agent.general.connectApps")}
                  </button>
                }
              >
                <ConnectedApps agentId={agent.id} />
              </Section>

              <Section
                label={t("agent.general.knowledge")}
                action={
                  <button
                    type="button"
                    onClick={() => {
                      props.onOpenKnowledge();
                      onClose();
                    }}
                    className="text-sm font-medium text-accent hover:underline"
                  >
                    {t("agent.general.openKnowledge")}
                  </button>
                }
              >
                <p className="text-sm text-fg-muted">{t("agent.general.knowledgeNote")}</p>
              </Section>

              {agent.custom && (
                <Section label={t("agent.general.deleteBot")}>
                  <div className="space-y-3">
                    <p className="text-sm text-fg-muted">{t("agent.general.deleteNote")}</p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void removeAgent()}
                        disabled={deleting}
                        className={dangerButton}
                      >
                        {deleting ? t("agent.common.deleting") : t("agent.general.deleteBot")}
                      </button>
                      <StatusText hint={deleteHint} />
                    </div>
                  </div>
                </Section>
              )}
            </>
          )}

          {tab === "skills" && <SkillsTab agent={agent} />}

          {tab === "goals" && (
            <GoalsView agents={[agent]} />
          )}

          {tab === "routines" && (
            <Section>
              <RoutinesTab agentId={agent.id} />
            </Section>
          )}

          {tab === "instructions" && (
            <Section>
              <div className="space-y-3">
                <p className="text-sm text-fg-muted">{t("agent.instructions.note")}</p>
                <textarea
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  rows={16}
                  disabled={instructionsLoading}
                  aria-label={t("agent.instructions.aria")}
                  spellCheck={false}
                  className="min-h-[50vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
                />
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void saveInstructions()}
                    disabled={instructionsSaving || instructionsLoading}
                    className={primaryButton}
                  >
                    {instructionsSaving ? t("agent.common.saving") : t("agent.common.save")}
                  </button>
                  <StatusText hint={instructionsHint} />
                </div>
              </div>
            </Section>
          )}

          {tab === "memory" && (
            <>
              <Section>
                <div className="space-y-3">
                  <p className="text-sm text-fg-muted">{t("agent.memory.note")}</p>
                  <textarea
                    value={memory}
                    onChange={(event) => setMemory(event.target.value)}
                    rows={14}
                    disabled={memoryLoading}
                    aria-label={t("agent.memory.aria", { owner: agent.owner })}
                    spellCheck={false}
                    className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
                  />
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void saveMemory()}
                      disabled={memorySaving || memoryLoading || memoryClearing}
                      className={primaryButton}
                    >
                      {memorySaving ? t("agent.common.saving") : t("agent.common.save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void clearMemory()}
                      disabled={memoryClearing || memoryLoading || memorySaving}
                      className={secondaryButton}
                    >
                      {memoryClearing ? t("agent.memory.clearing") : t("agent.memory.clear")}
                    </button>
                    <StatusText hint={memoryHint} />
                  </div>
                </div>
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lists the agent's Deep Agents skills (`skills/<name>/SKILL.md`), expandable to the full text. */
function SkillsTab({ agent }: { agent: Agent }) {
  const agentId = agent.id;
  const { t, language } = useT();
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
  }, [agentId, language]);

  async function remove(skill: Skill) {
    if (!window.confirm(t("agent.skills.deleteConfirm", { name: skill.title }))) return;
    setError(null);
    try {
      await api.deleteSkill(agentId, skill.name);
      setSkills((list) => list?.filter((item) => item.name !== skill.name) ?? null);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.skills.note")}</p>
        {error && <p className="text-sm text-danger">{error}</p>}
        {!skills && !error && <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>}
        {skills?.length === 0 && (
          <p className="text-sm text-fg-muted">{t("agent.skills.empty")}</p>
        )}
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
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {skill.title}
                        {skill.own && (
                          <span className="rounded-full bg-hover px-2 py-0.5 text-2xs text-fg-muted">
                            {t("agent.skills.own")}
                          </span>
                        )}
                      </span>
                      <span className="block text-[0.8125rem] font-medium text-fg-muted">{skill.description}</span>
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
                      {skill.own && agent.owned && (
                        <button
                          type="button"
                          onClick={() => void remove(skill)}
                          className="btn-danger mt-3"
                        >
                          {t("agent.common.delete")}
                        </button>
                      )}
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

/** Übersetzt den Status vom Server. Einen unbekannten zeigt die Oberfläche unverändert. */
const ROUTINE_STATUS_KEY: Record<string, MessageKey> = {
  ok: "agent.routines.status.ok",
  error: "agent.routines.status.error",
  skipped: "agent.routines.status.skipped",
};

function routineStatusLabel(status: string, t: TFn): string {
  const key = ROUTINE_STATUS_KEY[status];
  return key ? t(key) : status;
}

const ROUTINE_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

type RoutineForm = {
  name: string;
  prompt: string;
  time: string;
};

const EMPTY_ROUTINE_FORM: RoutineForm = { name: "", prompt: "", time: "09:00" };

/** Scheduled prompts the agent runs itself at a fixed time (Europe/Berlin). */
function RoutinesTab({ agentId }: { agentId: string }) {
  const { t, locale, language } = useT();
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<HintState>(null);

  const [pollKey, setPollKey] = useState(0);

  const [toggling, setToggling] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<RoutineForm | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editHint, setEditHint] = useState<HintState>(null);

  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState<RoutineForm>(EMPTY_ROUTINE_FORM);
  const [addSaving, setAddSaving] = useState(false);
  const [addHint, setAddHint] = useState<HintState>(null);

  useEffect(() => {
    let active = true;
    setRoutines(null);
    setError(null);
    setHint(null);
    setPollKey(0);
    setToggling(null);
    setStarting(null);
    setDeleting(null);
    setEditing(null);
    setEditForm(null);
    setEditHint(null);
    setAdding(false);
    setAddForm(EMPTY_ROUTINE_FORM);
    setAddHint(null);
    api
      .routines(agentId)
      .then((list) => {
        if (!active) return;
        setRoutines(list);
        if (list.some((routine) => routine.running)) {
          setPollKey((key) => key + 1);
        }
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId, language]);

  // Reload after a manual start (~3 s) and then every 5 s while any routine runs.
  // Leaving the tab unmounts the component and clears the timer.
  useEffect(() => {
    if (pollKey === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      try {
        const list = await api.routines(agentId);
        if (cancelled) return;
        setRoutines(list);
        if (list.some((routine) => routine.running)) {
          timer = setTimeout(() => void refresh(), 5000);
        }
      } catch (failure) {
        if (cancelled) return;
        setHint({ text: (failure as Error).message, error: true });
      }
    };
    timer = setTimeout(() => void refresh(), 3000);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [pollKey, agentId]);

  function startEdit(routine: Routine) {
    setEditing(routine.id);
    setEditForm({ name: routine.name, prompt: routine.prompt, time: routine.time });
    setEditHint(null);
    setHint(null);
  }

  // Schließt das Formular, ohne etwas zu speichern.
  function cancelEdit() {
    setEditing(null);
    setEditForm(null);
    setEditHint(null);
  }

  async function toggleRoutine(routine: Routine) {
    if (toggling) return;
    setToggling(routine.id);
    setHint(null);
    try {
      const updated = await api.updateRoutine(agentId, routine.id, {
        enabled: !routine.enabled,
      });
      setRoutines((list) =>
        list ? list.map((entry) => (entry.id === routine.id ? updated : entry)) : list,
      );
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setToggling(null);
    }
  }

  async function runRoutine(routine: Routine) {
    if (starting || routine.running) return;
    setStarting(routine.id);
    setHint(null);
    try {
      await api.runRoutine(agentId, routine.id);
      setRoutines((list) =>
        list
          ? list.map((entry) =>
              entry.id === routine.id ? { ...entry, running: true } : entry,
            )
          : list,
      );
      setPollKey((key) => key + 1);
      setHint({ text: t("agent.routines.started"), error: false });
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setStarting(null);
    }
  }

  // Nur eigene Routinen lassen sich löschen, Dreaming und Heartbeat gehören fest zum Bot.
  async function removeRoutine(routine: Routine) {
    if (deleting || routine.kind !== "custom") return;
    if (!window.confirm(t("agent.routines.deleteConfirm", { name: routine.name }))) return;
    setDeleting(routine.id);
    setHint(null);
    try {
      await api.deleteRoutine(agentId, routine.id);
      setRoutines((list) => (list ? list.filter((entry) => entry.id !== routine.id) : list));
      if (editing === routine.id) cancelEdit();
      setHint({ text: t("agent.routines.deleted"), error: false });
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    } finally {
      setDeleting(null);
    }
  }

  // Schickt nur geänderte Felder. Bei Dreaming und Heartbeat ist das nur die Uhrzeit.
  async function saveRoutineEdit(
    event: React.FormEvent<HTMLFormElement>,
    routine: Routine,
  ) {
    event.preventDefault();
    if (!editForm || editSaving) return;
    const time = editForm.time.trim();
    if (!time) {
      setEditHint({ text: t("agent.routines.timeRequired"), error: true });
      return;
    }
    if (!ROUTINE_TIME_PATTERN.test(time)) {
      setEditHint({ text: t("agent.routines.timeInvalid"), error: true });
      return;
    }
    const patch: RoutinePatch = {};
    if (routine.kind === "custom") {
      const name = editForm.name.trim();
      const prompt = editForm.prompt.trim();
      if (!name || !prompt) {
        setEditHint({ text: t("agent.routines.editRequired"), error: true });
        return;
      }
      if (name !== routine.name) patch.name = name;
      if (prompt !== routine.prompt) patch.prompt = prompt;
    }
    if (time !== routine.time) patch.time = time;
    if (Object.keys(patch).length === 0) {
      setEditHint({ text: t("agent.common.noChanges"), error: false });
      return;
    }
    setEditSaving(true);
    setEditHint(null);
    try {
      const updated = await api.updateRoutine(agentId, routine.id, patch);
      setRoutines((list) =>
        list ? list.map((entry) => (entry.id === routine.id ? updated : entry)) : list,
      );
      cancelEdit();
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (failure) {
      setEditHint({ text: (failure as Error).message, error: true });
    } finally {
      setEditSaving(false);
    }
  }

  async function addRoutine(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addSaving) return;
    const name = addForm.name.trim();
    const prompt = addForm.prompt.trim();
    const time = addForm.time.trim();
    if (!name || !prompt || !time) {
      setAddHint({ text: t("agent.routines.addRequired"), error: true });
      return;
    }
    if (!ROUTINE_TIME_PATTERN.test(time)) {
      setAddHint({ text: t("agent.routines.timeInvalid"), error: true });
      return;
    }
    setAddSaving(true);
    setAddHint(null);
    try {
      const payload: RoutinePayload = { name, prompt, time };
      const created = await api.addRoutine(agentId, payload);
      setRoutines((list) => [...(list ?? []), created]);
      setAddForm(EMPTY_ROUTINE_FORM);
      setAdding(false);
      setHint({ text: t("agent.routines.added"), error: false });
    } catch (failure) {
      setAddHint({ text: (failure as Error).message, error: true });
    } finally {
      setAddSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-fg-muted">{t("agent.routines.note")}</p>
      {error && <p className="text-sm text-danger">{error}</p>}
      {!routines && !error && <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>}
      {routines && (
        <>
          {routines.length === 0 && (
            <p className="text-sm text-fg-muted">{t("agent.routines.empty")}</p>
          )}
          {routines.length > 0 && (
            <ul className="space-y-2">
              {routines.map((routine) => {
                if (editing === routine.id && editForm) {
                  return (
                    <li
                      key={routine.id}
                      className="rounded-xl border border-stroke bg-pane p-3.5"
                    >
                      <form
                        onSubmit={(event) => void saveRoutineEdit(event, routine)}
                        className="space-y-3"
                      >
                        {routine.kind === "custom" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="block text-[0.8125rem] font-medium text-fg-muted">
                                {t("agent.common.name")}
                              </span>
                              <input
                                value={editForm.name}
                                onChange={(event) =>
                                  setEditForm({ ...editForm, name: event.target.value })
                                }
                                maxLength={60}
                                aria-label={t("agent.common.name")}
                                className={fieldInput}
                              />
                            </label>
                            <label className="block space-y-1.5">
                              <span className="block text-[0.8125rem] font-medium text-fg-muted">
                                {t("agent.routines.prompt")}
                              </span>
                              <textarea
                                value={editForm.prompt}
                                onChange={(event) =>
                                  setEditForm({ ...editForm, prompt: event.target.value })
                                }
                                rows={4}
                                maxLength={4000}
                                aria-label={t("agent.routines.prompt")}
                                className={fieldTextarea}
                              />
                            </label>
                          </>
                        ) : (
                          <div className="space-y-1.5">
                            <p className="text-sm font-medium">{routine.name}</p>
                            <p className="text-xs text-fg-muted">
                              {t("agent.routines.promptReadonly")}
                            </p>
                            <p className="whitespace-pre-wrap text-xs text-fg-muted">
                              {routine.prompt}
                            </p>
                          </div>
                        )}
                        <label className="block space-y-1.5">
                          <span className="block text-[0.8125rem] font-medium text-fg-muted">
                            {t("agent.routines.time")}
                          </span>
                          <input
                            type="time"
                            value={editForm.time}
                            onChange={(event) =>
                              setEditForm({ ...editForm, time: event.target.value })
                            }
                            aria-label={t("agent.routines.time")}
                            className={`${fieldInput} max-w-[10rem]`}
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={editSaving}
                            className={primaryButton}
                          >
                            {editSaving ? t("agent.common.saving") : t("agent.common.save")}
                          </button>
                          <button
                            type="button"
                            onClick={cancelEdit}
                            disabled={editSaving}
                            className={secondaryButton}
                          >
                            {t("agent.common.cancel")}
                          </button>
                          <StatusText hint={editHint} />
                        </div>
                      </form>
                    </li>
                  );
                }
                return (
                  <li
                    key={routine.id}
                    className="rounded-xl border border-stroke bg-pane p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-medium">{routine.name}</p>
                          {routine.kind !== "custom" && (
                            <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent">
                              {t("agent.routines.standard")}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-fg-muted">
                          {t("agent.routines.dailyAt", { time: routine.time })}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-fg-muted">
                          {routine.enabled
                            ? t("agent.routines.enabled")
                            : t("agent.routines.disabled")}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={routine.enabled}
                          aria-label={t("agent.routines.toggleAria", {
                            name: routine.name,
                            action: routine.enabled
                              ? t("agent.routines.disable")
                              : t("agent.routines.enable"),
                          })}
                          onClick={() => void toggleRoutine(routine)}
                          disabled={toggling === routine.id}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                            routine.enabled ? "bg-accent" : "bg-stroke-strong"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform ${
                              routine.enabled
                                ? "translate-x-4 bg-accent-fg"
                                : "bg-pane ring-1 ring-stroke"
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <details className="mt-2 text-xs text-fg-muted">
                      <summary className="cursor-pointer select-none hover:text-fg">
                        {t("agent.routines.prompt")}
                      </summary>
                      <p className="mt-1 whitespace-pre-wrap">{routine.prompt}</p>
                    </details>

                    <div className="mt-2 space-y-1 text-xs text-fg-muted">
                      {routine.running && (
                        <p className="text-accent">{t("agent.routines.running")}</p>
                      )}
                      {routine.last_run_at ? (
                        <>
                          <p>
                            {t("agent.routines.lastRun", {
                              date: formatGoalTimestamp(routine.last_run_at, locale),
                            })}
                            {routine.last_status && (
                              <span
                                className={
                                  routine.last_status === "error"
                                    ? "text-danger"
                                    : undefined
                                }
                              >
                                {" "}
                                – {routineStatusLabel(routine.last_status, t)}
                              </span>
                            )}
                          </p>
                          {routine.last_message && (
                            <p
                              title={routine.last_message}
                              className={`break-words ${
                                routine.last_status === "error"
                                  ? "text-danger"
                                  : ""
                              }`}
                            >
                              {truncateRoutineMessage(routine.last_message)}
                            </p>
                          )}
                        </>
                      ) : (
                        !routine.running && <p>{t("agent.routines.notRun")}</p>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void runRoutine(routine)}
                        disabled={routine.running || starting === routine.id}
                        className={primaryButton}
                      >
                        {starting === routine.id
                          ? t("agent.routines.starting")
                          : t("agent.routines.runNow")}
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(routine)}
                        className={secondaryButton}
                      >
                        {t("agent.common.edit")}
                      </button>
                      {routine.kind === "custom" && (
                        <button
                          type="button"
                          onClick={() => void removeRoutine(routine)}
                          disabled={deleting === routine.id}
                          className={dangerButton}
                        >
                          {deleting === routine.id
                            ? t("agent.common.deleting")
                            : t("agent.common.delete")}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {adding ? (
            <form
              onSubmit={(event) => void addRoutine(event)}
              className="space-y-3 rounded-xl border border-stroke bg-pane p-3.5"
            >
              <p className="text-sm font-medium">{t("agent.routines.new")}</p>
              <label className="block space-y-1.5">
                <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.common.name")}</span>
                <input
                  value={addForm.name}
                  onChange={(event) => setAddForm({ ...addForm, name: event.target.value })}
                  maxLength={60}
                  aria-label={t("agent.common.name")}
                  className={fieldInput}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.routines.prompt")}</span>
                <textarea
                  value={addForm.prompt}
                  onChange={(event) =>
                    setAddForm({ ...addForm, prompt: event.target.value })
                  }
                  rows={4}
                  maxLength={4000}
                  aria-label={t("agent.routines.prompt")}
                  className={fieldTextarea}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.routines.time")}</span>
                <input
                  type="time"
                  value={addForm.time}
                  onChange={(event) => setAddForm({ ...addForm, time: event.target.value })}
                  aria-label={t("agent.routines.time")}
                  className={`${fieldInput} max-w-[10rem]`}
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" disabled={addSaving} className={primaryButton}>
                  {addSaving ? t("agent.common.saving") : t("agent.common.add")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setAddForm(EMPTY_ROUTINE_FORM);
                    setAddHint(null);
                  }}
                  disabled={addSaving}
                  className={secondaryButton}
                >
                  {t("agent.common.cancel")}
                </button>
                <StatusText hint={addHint} />
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAdding(true);
                setAddHint(null);
                setHint(null);
              }}
              className={`${secondaryButton} inline-flex items-center gap-1.5`}
            >
              <PlusIcon className="h-4 w-4" />
              {t("agent.routines.add")}
            </button>
          )}
          <StatusText hint={hint} />
        </>
      )}
    </div>
  );
}

/** Kürzt die Meldung des letzten Laufs auf eine Zeile. */
function truncateRoutineMessage(message: string, max = 160): string {
  const flat = message.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Apps (MCP servers) connected to this agent; their tools are loaded on every turn. */
function ConnectedApps({ agentId }: { agentId: string }) {
  const { t, language } = useT();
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
  }, [agentId, language]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!apps) return <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>;
  if (apps.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <PlugIcon className="h-4 w-4 shrink-0" />
        {t("agent.apps.empty")}
      </p>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {apps.map((app) => (
        <li
          key={app.key}
          className="flex items-center gap-2 rounded-full border border-stroke bg-pane py-1 pr-3 pl-1 text-sm font-medium"
        >
          <span className="[&_img]:h-6 [&_img]:w-6 [&_img]:rounded-full [&_img]:p-0.5 [&>span]:h-6 [&>span]:w-6 [&>span]:rounded-full [&>span]:text-xs">
            <AppIcon name={app.name} src={fileUrl(`/api/tools/${app.key}/icon`)} />
          </span>
          {app.name}
          <span
            className="h-1.5 w-1.5 rounded-full bg-success"
            aria-label={t("agent.apps.connected")}
          />
        </li>
      ))}
    </ul>
  );
}

/** Abschnitt mit Überschrift, in allen Reitern gleich. */
function Section({
  label,
  action,
  children,
}: {
  label?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      {(label || action) && (
        <div className="mb-2 flex items-center justify-between gap-3">
          {label && <h2 className="text-sm font-medium text-fg-muted">{label}</h2>}
          {action}
        </div>
      )}
      <div className="rounded-2xl border border-stroke bg-card p-4">{children}</div>
    </section>
  );
}

/** Rückmeldung nach dem Speichern, Fehler in Rot. */
function StatusText({ hint }: { hint: HintState }) {
  if (!hint) return null;
  return (
    <p
      role="status"
      className={`text-xs ${hint.error ? "text-danger" : "text-fg-muted"}`}
    >
      {hint.text}
    </p>
  );
}

/**
 * Schneidet die Mitte eines Bildes quadratisch zu und verkleinert sie auf 256 Pixel. So bleibt die
 * Datei klein und passt in den runden Rahmen.
 */
async function cropToSquarePng(file: File, t: TFn): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url, t);
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (!side) throw new Error(t("agent.image.unreadable"));
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("agent.image.unsupported"));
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
        else reject(new Error(t("agent.image.saveFailed")));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Lädt ein Bild fertig, bevor es gezeichnet wird. */
function loadImage(url: string, t: TFn): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t("agent.image.unreadable")));
    image.src = url;
  });
}
