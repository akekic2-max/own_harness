"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  API_URL,
  type Agent,
  type Connection,
  type Goal,
  type GoalPatch,
  type GoalPayload,
  type GoalStatus,
  type ModelChoice,
  type Provider,
  type Routine,
  type RoutinePatch,
  type RoutinePayload,
  type Skill,
} from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { Avatar } from "./Avatar";
import { ChevronIcon, CloseIcon, LockIcon, PlugIcon, PlusIcon } from "./Icons";
import { Markdown } from "./Markdown";
import { AppIcon } from "./ToolsView";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";
import { GOAL_STATUS_LABELS, GOAL_STATUS_ORDER, GoalStatusBadge } from "./goals/GoalStatusBadge";
import { StatusLine } from "./goals/StatusLine";
import { formatGoalDay, formatGoalTimestamp } from "./goals/format";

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

type Tab = "general" | "instructions" | "memory" | "goals" | "routines" | "skills";
type HintState = { text: string; error: boolean } | null;
type TFn = ReturnType<typeof useT>["t"];

const TABS: { key: Tab; labelKey: MessageKey }[] = [
  { key: "general", labelKey: "agent.tabs.general" },
  { key: "instructions", labelKey: "agent.tabs.instructions" },
  { key: "memory", labelKey: "agent.tabs.memory" },
  { key: "goals", labelKey: "agent.tabs.goals" },
  { key: "routines", labelKey: "agent.tabs.routines" },
  { key: "skills", labelKey: "agent.tabs.skills" },
];

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";
const dangerButton =
  "shrink-0 rounded-lg border border-red-600/40 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-600/10 disabled:opacity-50 dark:text-red-400";
const fieldInput =
  "w-full rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted";
const fieldTextarea =
  "w-full resize-y rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted";

export function AgentWindow(props: Props) {
  const { agent, providers, onClose } = props;
  const { t, language } = useT();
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

  const bannerGradient = `linear-gradient(120deg, color-mix(in srgb, ${agent.template.color} 55%, black) 0%, color-mix(in srgb, ${agent.template.color} 25%, black) 60%, color-mix(in srgb, ${agent.template.color} 40%, black) 100%)`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("agent.window.editLabel")}
      className="fixed inset-0 z-40 overflow-y-auto bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label={t("agent.common.close")}
          title={t("agent.common.close")}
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
          {t("agent.window.private")}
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
                      className="min-w-0 flex-1 rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted"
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
                    className="text-sm text-fg-muted hover:text-fg"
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

          {tab === "skills" && <SkillsTab agentId={agent.id} />}

          {tab === "goals" && (
            <Section>
              <GoalsTab agentId={agent.id} />
            </Section>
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
                  className="min-h-[50vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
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
                    className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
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
function SkillsTab({ agentId }: { agentId: string }) {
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

  return (
    <Section>
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{t("agent.skills.note")}</p>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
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

type GoalEditForm = {
  title: string;
  status: GoalStatus;
  desired_outcome: string;
  current_state: string;
  next_step: string;
};

type GoalAddForm = {
  title: string;
  desired_outcome: string;
  next_step: string;
  current_state: string;
};

const EMPTY_GOAL_ADD: GoalAddForm = {
  title: "",
  desired_outcome: "",
  next_step: "",
  current_state: "",
};

/** Goals of the agent. The agent maintains them in its memory; users can add and edit them here. */
function GoalsTab({ agentId }: { agentId: string }) {
  const { t, locale, language } = useT();
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<HintState>(null);

  const [editing, setEditing] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<GoalEditForm | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editHint, setEditHint] = useState<HintState>(null);

  const [adding, setAdding] = useState(false);
  const [addForm, setAddForm] = useState<GoalAddForm>(EMPTY_GOAL_ADD);
  const [addSaving, setAddSaving] = useState(false);
  const [addHint, setAddHint] = useState<HintState>(null);

  const [assistQuestions, setAssistQuestions] = useState<string[] | null>(null);
  const [assistAnswers, setAssistAnswers] = useState<string[]>([]);
  const [assistBusy, setAssistBusy] = useState(false);
  const [assistError, setAssistError] = useState<string | null>(null);
  const assistSeq = useRef(0);

  useEffect(() => {
    let active = true;
    assistSeq.current += 1;
    setGoals(null);
    setError(null);
    setHint(null);
    setEditing(null);
    setEditForm(null);
    setEditHint(null);
    setAdding(false);
    setAddForm(EMPTY_GOAL_ADD);
    setAddHint(null);
    setAssistQuestions(null);
    setAssistAnswers([]);
    setAssistBusy(false);
    setAssistError(null);
    api
      .goals(agentId)
      .then((list) => active && setGoals(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId, language]);

  function startEdit(goal: Goal) {
    setEditing(goal.slug);
    setEditForm({
      title: goal.title,
      status: goal.status,
      desired_outcome: goal.desired_outcome,
      current_state: goal.current_state,
      next_step: goal.next_step,
    });
    setEditHint(null);
    setHint(null);
  }

  function cancelEdit() {
    setEditing(null);
    setEditForm(null);
    setEditHint(null);
  }

  async function saveGoal(event: React.FormEvent<HTMLFormElement>, goal: Goal) {
    event.preventDefault();
    if (!editForm || editSaving) return;
    const title = editForm.title.trim();
    const desiredOutcome = editForm.desired_outcome.trim();
    const nextStep = editForm.next_step.trim();
    if (!title || !desiredOutcome || !nextStep) {
      setEditHint({ text: t("agent.goals.required"), error: true });
      return;
    }
    const patch: GoalPatch = {};
    if (title !== goal.title) patch.title = title;
    if (editForm.status !== goal.status) patch.status = editForm.status;
    if (desiredOutcome !== goal.desired_outcome) patch.desired_outcome = desiredOutcome;
    if (editForm.current_state.trim() !== goal.current_state) {
      patch.current_state = editForm.current_state.trim();
    }
    if (nextStep !== goal.next_step) patch.next_step = nextStep;
    if (Object.keys(patch).length === 0) {
      setEditHint({ text: t("agent.common.noChanges"), error: false });
      return;
    }
    setEditSaving(true);
    setEditHint(null);
    try {
      const updated = await api.updateGoal(agentId, goal.slug, patch);
      setGoals((list) =>
        list ? list.map((entry) => (entry.slug === goal.slug ? updated : entry)) : list,
      );
      cancelEdit();
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (failure) {
      setEditHint({ text: (failure as Error).message, error: true });
    } finally {
      setEditSaving(false);
    }
  }

  async function addGoal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (addSaving || assistBusy) return;
    const title = addForm.title.trim();
    const desiredOutcome = addForm.desired_outcome.trim();
    const nextStep = addForm.next_step.trim();
    if (!title || !desiredOutcome || !nextStep) {
      setAddHint({ text: t("agent.goals.required"), error: true });
      return;
    }
    setAddSaving(true);
    setAddHint(null);
    try {
      const payload: GoalPayload = {
        title,
        desired_outcome: desiredOutcome,
        next_step: nextStep,
      };
      const currentState = addForm.current_state.trim();
      if (currentState) payload.current_state = currentState;
      const created = await api.addGoal(agentId, payload);
      setGoals((list) => [...(list ?? []), created]);
      resetAssist();
      setAddForm(EMPTY_GOAL_ADD);
      setAdding(false);
      setHint({ text: t("agent.goals.added"), error: false });
    } catch (failure) {
      setAddHint({ text: (failure as Error).message, error: true });
    } finally {
      setAddSaving(false);
    }
  }

  function resetAssist() {
    assistSeq.current += 1;
    setAssistQuestions(null);
    setAssistAnswers([]);
    setAssistBusy(false);
    setAssistError(null);
  }

  async function requestAssist(answers: { question: string; answer: string }[]) {
    const title = addForm.title.trim();
    if (!title || assistBusy) return;
    const seq = ++assistSeq.current;
    setAssistBusy(true);
    setAssistError(null);
    try {
      const result = await api.assistGoal(agentId, {
        title,
        desired_outcome: addForm.desired_outcome.trim(),
        answers,
      });
      if (seq !== assistSeq.current) return;
      if (result.questions.length > 0) {
        setAssistQuestions(result.questions);
        setAssistAnswers((current) => result.questions.map((_, index) => current[index] ?? ""));
        return;
      }
      if (result.draft) {
        const draft = result.draft;
        setAddForm((form) => ({
          ...form,
          title: draft.title.trim() || form.title,
          desired_outcome: draft.desired_outcome,
          next_step: draft.next_step,
        }));
        setAssistQuestions(null);
        setAssistAnswers([]);
        setAddHint({ text: t("agent.goals.assistFilled"), error: false });
        return;
      }
      setAssistError(t("agent.goals.assistFailed"));
    } catch (failure) {
      if (seq !== assistSeq.current) return;
      setAssistError((failure as Error).message);
    } finally {
      if (seq === assistSeq.current) setAssistBusy(false);
    }
  }

  function startAssist() {
    if (!addForm.title.trim() || assistBusy || addSaving) return;
    setAssistQuestions(null);
    setAssistAnswers([]);
    setAddHint(null);
    void requestAssist([]);
  }

  function continueAssist() {
    if (!assistQuestions || assistBusy || addSaving) return;
    void requestAssist(
      assistQuestions.map((question, index) => ({
        question,
        answer: (assistAnswers[index] ?? "").trim(),
      })),
    );
  }

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
  if (!goals) return <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>;

  return (
    <div className="space-y-3">
      {goals.length === 0 && <p className="text-sm text-fg-muted">{t("agent.goals.empty")}</p>}
      {goals.length > 0 && (
        <ul className="space-y-2">
          {goals.map((goal) => {
            if (editing === goal.slug && editForm) {
              return (
                <li key={goal.slug} className="rounded-xl border border-stroke bg-pane p-3">
                  <form
                    onSubmit={(event) => void saveGoal(event, goal)}
                    className="space-y-3"
                  >
                    <label className="block space-y-1.5">
                      <span className="block text-sm text-fg-muted">
                        {t("agent.common.title")}
                      </span>
                      <input
                        value={editForm.title}
                        onChange={(event) =>
                          setEditForm({ ...editForm, title: event.target.value })
                        }
                        maxLength={120}
                        aria-label={t("agent.common.title")}
                        className={fieldInput}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm text-fg-muted">
                        {t("agent.common.status")}
                      </span>
                      <select
                        value={editForm.status}
                        onChange={(event) =>
                          setEditForm({
                            ...editForm,
                            status: event.target.value as GoalStatus,
                          })
                        }
                        aria-label={t("agent.common.status")}
                        className={fieldInput}
                      >
                        {GOAL_STATUS_ORDER.map((value) => (
                          <option key={value} value={value}>
                            {t(GOAL_STATUS_LABELS[value])}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm text-fg-muted">
                        {t("agent.goals.desiredOutcome")}
                      </span>
                      <textarea
                        value={editForm.desired_outcome}
                        onChange={(event) =>
                          setEditForm({ ...editForm, desired_outcome: event.target.value })
                        }
                        rows={2}
                        maxLength={1000}
                        aria-label={t("agent.goals.desiredOutcome")}
                        className={fieldTextarea}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm text-fg-muted">
                        {t("agent.goals.currentState")}
                      </span>
                      <textarea
                        value={editForm.current_state}
                        onChange={(event) =>
                          setEditForm({ ...editForm, current_state: event.target.value })
                        }
                        rows={2}
                        maxLength={1000}
                        aria-label={t("agent.goals.currentState")}
                        className={fieldTextarea}
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block text-sm text-fg-muted">
                        {t("agent.goals.nextStep")}
                      </span>
                      <textarea
                        value={editForm.next_step}
                        onChange={(event) =>
                          setEditForm({ ...editForm, next_step: event.target.value })
                        }
                        rows={2}
                        maxLength={500}
                        aria-label={t("agent.goals.nextStep")}
                        className={fieldTextarea}
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="submit" disabled={editSaving} className={primaryButton}>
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
              <li key={goal.slug} className="rounded-xl border border-stroke bg-pane p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium">{goal.title}</p>
                  <div className="flex shrink-0 items-center gap-2">
                    <GoalStatusBadge status={goal.status} />
                    <button
                      type="button"
                      onClick={() => startEdit(goal)}
                      className="text-sm text-fg-muted hover:text-fg"
                    >
                      {t("agent.common.edit")}
                    </button>
                  </div>
                </div>
                {goal.waiting && goal.last_update?.needs_user && (
                  <p className="mt-2 text-sm font-medium text-accent">
                    {t("agent.goals.waiting", { text: goal.last_update.needs_user })}
                  </p>
                )}
                <dl className="mt-2 space-y-1.5 text-sm">
                  <div>
                    <dt className="text-xs text-fg-muted">{t("agent.goals.desiredOutcome")}</dt>
                    <dd>{goal.desired_outcome || "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-fg-muted">{t("agent.goals.currentState")}</dt>
                    <dd>{goal.current_state || "–"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-fg-muted">{t("agent.goals.nextStep")}</dt>
                    <dd>{goal.next_step || "–"}</dd>
                  </div>
                </dl>
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-fg-muted">
                  <span>
                    {goal.last_update
                      ? t("agent.goals.lastUpdate", {
                          date: formatGoalTimestamp(goal.last_update.created_at, locale),
                        })
                      : t("agent.goals.noUpdate")}
                  </span>
                  <span>
                    {t("agent.goals.created", { date: formatGoalDay(goal.created, locale) })}
                  </span>
                  <span>
                    {t("agent.goals.updated", { date: formatGoalDay(goal.updated, locale) })}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <form
          onSubmit={(event) => void addGoal(event)}
          className="space-y-3 rounded-xl border border-stroke bg-pane p-3"
        >
          <p className="text-sm font-medium">{t("agent.goals.new")}</p>
          <label className="block space-y-1.5">
            <span className="block text-sm text-fg-muted">{t("agent.common.title")}</span>
            <input
              value={addForm.title}
              onChange={(event) => setAddForm({ ...addForm, title: event.target.value })}
              maxLength={120}
              aria-label={t("agent.common.title")}
              className={fieldInput}
            />
          </label>
          <div className="space-y-2">
            {assistQuestions === null ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={startAssist}
                    disabled={!addForm.title.trim() || assistBusy || addSaving}
                    className={secondaryButton}
                  >
                    {t("agent.goals.assist")}
                  </button>
                  {assistBusy && (
                    <StatusLine text={t("agent.goals.assistWorking")} className="text-xs" />
                  )}
                </div>
                <p className="text-xs text-fg-muted">{t("agent.goals.assistHint")}</p>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-sm font-medium">{t("agent.goals.assistQuestions")}</p>
                {assistQuestions.map((question, index) => (
                  <label key={`${index}-${question}`} className="block space-y-1.5">
                    <span className="block text-sm text-fg-muted">{question}</span>
                    <textarea
                      value={assistAnswers[index] ?? ""}
                      onChange={(event) =>
                        setAssistAnswers((list) =>
                          list.map((value, position) =>
                            position === index ? event.target.value : value,
                          ),
                        )
                      }
                      rows={2}
                      maxLength={1000}
                      placeholder={t("agent.goals.assistAnswerPlaceholder")}
                      className={fieldTextarea}
                    />
                  </label>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={continueAssist}
                    disabled={assistBusy || addSaving}
                    className={primaryButton}
                  >
                    {t("agent.goals.assistNext")}
                  </button>
                  <button
                    type="button"
                    onClick={resetAssist}
                    disabled={assistBusy || addSaving}
                    className={secondaryButton}
                  >
                    {t("agent.common.cancel")}
                  </button>
                  {assistBusy && (
                    <StatusLine text={t("agent.goals.assistWorking")} className="text-xs" />
                  )}
                </div>
              </div>
            )}
            {assistError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {assistError}
              </p>
            )}
          </div>
          <label className="block space-y-1.5">
            <span className="block text-sm text-fg-muted">{t("agent.goals.desiredOutcome")}</span>
            <textarea
              value={addForm.desired_outcome}
              onChange={(event) =>
                setAddForm({ ...addForm, desired_outcome: event.target.value })
              }
              rows={2}
              maxLength={1000}
              aria-label={t("agent.goals.desiredOutcome")}
              className={fieldTextarea}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm text-fg-muted">{t("agent.goals.currentState")}</span>
            <textarea
              value={addForm.current_state}
              onChange={(event) => setAddForm({ ...addForm, current_state: event.target.value })}
              rows={2}
              maxLength={1000}
              placeholder={t("agent.goals.currentStatePlaceholder")}
              aria-label={t("agent.goals.currentState")}
              className={fieldTextarea}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm text-fg-muted">{t("agent.goals.nextStep")}</span>
            <textarea
              value={addForm.next_step}
              onChange={(event) => setAddForm({ ...addForm, next_step: event.target.value })}
              rows={2}
              maxLength={500}
              aria-label={t("agent.goals.nextStep")}
              className={fieldTextarea}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={addSaving || assistBusy} className={primaryButton}>
              {addSaving ? t("agent.common.saving") : t("agent.goals.addSubmit")}
            </button>
            <button
              type="button"
              onClick={() => {
                resetAssist();
                setAdding(false);
                setAddForm(EMPTY_GOAL_ADD);
                setAddHint(null);
              }}
              disabled={addSaving || assistBusy}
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
            resetAssist();
            setAdding(true);
            setAddHint(null);
            setHint(null);
          }}
          className={`${secondaryButton} inline-flex items-center gap-1.5`}
        >
          <PlusIcon className="h-4 w-4" />
          {t("agent.goals.add")}
        </button>
      )}
      <StatusText hint={hint} />
    </div>
  );
}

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
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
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
                      className="rounded-xl border border-stroke bg-pane p-3"
                    >
                      <form
                        onSubmit={(event) => void saveRoutineEdit(event, routine)}
                        className="space-y-3"
                      >
                        {routine.kind === "custom" ? (
                          <>
                            <label className="block space-y-1.5">
                              <span className="block text-sm text-fg-muted">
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
                              <span className="block text-sm text-fg-muted">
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
                          <span className="block text-sm text-fg-muted">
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
                    className="rounded-xl border border-stroke bg-pane p-3"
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
                            routine.enabled ? "bg-accent" : "bg-stroke"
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
                                    ? "text-red-600 dark:text-red-400"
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
                                  ? "text-red-600 dark:text-red-400"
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
              className="space-y-3 rounded-xl border border-stroke bg-pane p-3"
            >
              <p className="text-sm font-medium">{t("agent.routines.new")}</p>
              <label className="block space-y-1.5">
                <span className="block text-sm text-fg-muted">{t("agent.common.name")}</span>
                <input
                  value={addForm.name}
                  onChange={(event) => setAddForm({ ...addForm, name: event.target.value })}
                  maxLength={60}
                  aria-label={t("agent.common.name")}
                  className={fieldInput}
                />
              </label>
              <label className="block space-y-1.5">
                <span className="block text-sm text-fg-muted">{t("agent.routines.prompt")}</span>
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
                <span className="block text-sm text-fg-muted">{t("agent.routines.time")}</span>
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
                  {addSaving ? t("agent.common.saving") : t("agent.goals.addSubmit")}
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

  if (error) return <p className="text-sm text-red-600 dark:text-red-400">{error}</p>;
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
          className="flex items-center gap-2 rounded-full border border-stroke bg-pane py-1 pr-3 pl-1 text-sm"
        >
          <span className="[&_img]:h-6 [&_img]:w-6 [&_img]:rounded-full [&_img]:p-0.5 [&>span]:h-6 [&>span]:w-6 [&>span]:rounded-full [&>span]:text-xs">
            <AppIcon name={app.name} src={`${API_URL}/api/tools/${app.key}/icon`} />
          </span>
          {app.name}
          <span
            className="h-1.5 w-1.5 rounded-full bg-emerald-500"
            aria-label={t("agent.apps.connected")}
          />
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
  label?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      {(label || action) && (
        <div className="mb-2 flex items-center justify-between gap-3">
          {label && <h2 className="text-sm text-fg-muted">{label}</h2>}
          {action}
        </div>
      )}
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

function loadImage(url: string, t: TFn): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(t("agent.image.unreadable")));
    image.src = url;
  });
}
