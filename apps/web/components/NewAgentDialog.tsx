"use client";

import { useEffect, useRef, useState } from "react";
import {
  api,
  type AgentDraft,
  type GoalDraft,
  type ModelChoice,
  type NewAgentPayload,
  type Provider,
} from "@/lib/api";
import { figureText, randomFigure } from "@/lib/creature";
import { useT, type MessageKey } from "@/lib/i18n";
import { CloseIcon, PlusIcon } from "./Icons";
import { EffortSelect } from "./EffortSelect";
import { FigurePicker } from "./FigurePicker";
import { ModelSelect } from "./ModelSelect";
import { windowBanner, windowBannerHeight, windowCloseButton } from "./ui";

type Props = {
  providers: Provider[];
  onClose: () => void;
  onCreated: (payload: NewAgentPayload) => Promise<unknown>;
};

type Step = 1 | 2 | 3;
type Busy = "questions" | "draft" | "create" | null;

// Kept in sync with PALETTE in harness_api/agent_builder.py.
const PALETTE = [
  "#2563eb",
  "#16a34a",
  "#c026d3",
  "#dc2626",
  "#d97706",
  "#0891b2",
  "#7c3aed",
  "#db2777",
];

const EXAMPLES: { labelKey: MessageKey; textKey: MessageKey }[] = [
  {
    labelKey: "agent.new.example.newsletter.label",
    textKey: "agent.new.example.newsletter.text",
  },
  {
    labelKey: "agent.new.example.support.label",
    textKey: "agent.new.example.support.text",
  },
  {
    labelKey: "agent.new.example.linkedin.label",
    textKey: "agent.new.example.linkedin.text",
  },
];

const STEPS: { step: Step; labelKey: MessageKey }[] = [
  { step: 1, labelKey: "agent.new.step.describe" },
  { step: 2, labelKey: "agent.new.step.questions" },
  { step: 3, labelKey: "agent.new.step.review" },
];

const primaryButton =
  "btn-primary";
const secondaryButton =
  "btn-secondary";
const fieldInput =
  "w-full rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field";

const MAX_GOALS = 5;
const emptyGoal = (): GoalDraft => ({ title: "", desired_outcome: "", next_step: "" });

/**
 * Neuer Bot in drei Schritten: beschreiben, Rückfragen beantworten, Entwurf prüfen. Gespeichert
 * wird erst ganz am Ende.
 */
export function NewAgentDialog({ providers, onClose, onCreated }: Props) {
  const { t } = useT();
  const [step, setStep] = useState<Step>(1);
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState<AgentDraft | null>(null);
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
  // Vorauswahl per Zufall, damit nicht jeder neue Bot gleich aussieht.
  const [figure, setFigure] = useState(randomFigure);
  const [instructions, setInstructions] = useState("");
  const [goals, setGoals] = useState<GoalDraft[]>([]);
  const [model, setModel] = useState<ModelChoice>(() => ({
    provider: providers[0]?.key ?? "opencode",
    model: "",
    effort: null,
  }));
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Escape schließt den Dialog. Die Tab-Taste bleibt darin, damit man nicht unbemerkt dahinter
  // landet.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog.current) return;
      const focusable = Array.from(
        dialog.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  // Schritt 1 zu 2: Die KI stellt Rückfragen. Ein älterer Entwurf passt danach nicht mehr.
  async function loadQuestions() {
    if (description.trim().length < 20 || busy !== null) return;
    setBusy("questions");
    setError(null);
    try {
      const data = await api.agentQuestions(description.trim());
      setQuestions(data.questions);
      setAnswers(data.questions.map(() => ""));
      setDraft(null);
      setStep(2);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Schritt 2 zu 3: Aus den Antworten wird ein Entwurf, den man noch ändern kann.
  async function loadDraft() {
    if (busy !== null) return;
    setBusy("draft");
    setError(null);
    try {
      const result = await api.draftAgent(
        description.trim(),
        questions.map((question, index) => ({
          question,
          answer: (answers[index] ?? "").trim(),
        })),
      );
      setDraft(result);
      setName(result.name);
      setTagline(result.tagline);
      setColor(result.color);
      setInstructions(result.instructions);
      setGoals((result.goals ?? []).slice(0, MAX_GOALS));
      setStep(3);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function updateGoal(index: number, patch: Partial<GoalDraft>) {
    setGoals((list) =>
      list.map((goal, position) => (position === index ? { ...goal, ...patch } : goal)),
    );
  }

  function removeGoal(index: number) {
    setGoals((list) => list.filter((_, position) => position !== index));
  }

  function addGoal() {
    setGoals((list) => (list.length >= MAX_GOALS ? list : [...list, emptyGoal()]));
  }

  // Ganz leere Ziele werden weggelassen. Halb ausgefüllte sind ein Fehler, damit nichts verloren
  // geht.
  async function createAgent() {
    if (!draft || busy !== null) return;
    const trimmedName = name.trim();
    const trimmedTagline = tagline.trim();
    if (!trimmedName || !trimmedTagline || !instructions.trim()) {
      setError(t("agent.new.required"));
      return;
    }
    const filledGoals = goals
      .map((goal) => ({
        title: goal.title.trim(),
        desired_outcome: goal.desired_outcome.trim(),
        next_step: goal.next_step.trim(),
      }))
      .filter((goal) => goal.title || goal.desired_outcome || goal.next_step);
    if (filledGoals.some((goal) => !goal.title || !goal.desired_outcome || !goal.next_step)) {
      setError(t("agent.new.goalsRequired"));
      return;
    }
    setBusy("create");
    setError(null);
    try {
      await onCreated({
        name: trimmedName,
        tagline: trimmedTagline,
        color,
        figure: figureText(figure),
        suggestions: draft.suggestions,
        instructions,
        goals: filledGoals,
        model,
      });
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(null);
    }
  }

  const bannerColor = draft ? color : "var(--accent)";
  const bannerGradient = windowBanner(bannerColor);

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={t("agent.new.title")}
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
        <h1 className="mt-2 text-2xl font-semibold">{t("agent.new.title")}</h1>
        <p className="mt-1 text-sm text-fg-muted" aria-label={t("agent.new.progress")}>
          {STEPS.map((entry, index) => (
            <span key={entry.step}>
              {index > 0 && " · "}
              <span className={entry.step === step ? "font-medium text-fg" : undefined}>
                {t(entry.labelKey)}
              </span>
            </span>
          ))}
        </p>

        <div className="mt-6 space-y-6">
          {step === 1 && (
            <Section label={t("agent.new.description")}>
              <div className="space-y-3">
                <h2 className="text-base font-semibold">{t("agent.new.heading")}</h2>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={5}
                  maxLength={2000}
                  placeholder={t("agent.new.example.newsletter.text")}
                  aria-label={t("agent.new.heading")}
                  className="min-h-[140px] w-full resize-y rounded-xl border border-stroke bg-field p-3 text-sm leading-relaxed focus-field"
                />
                <div className="flex flex-wrap gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example.labelKey}
                      type="button"
                      onClick={() => setDescription(t(example.textKey))}
                      title={t(example.textKey)}
                      className="rounded-full border border-stroke bg-pane px-3 py-1 text-xs font-medium text-fg-muted hover:border-stroke-strong hover:text-fg"
                    >
                      {t(example.labelKey)}
                    </button>
                  ))}
                </div>
                <ErrorText error={error} />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void loadQuestions()}
                    disabled={description.trim().length < 20 || busy !== null}
                    className={primaryButton}
                  >
                    {busy === "questions" ? t("agent.new.thinking") : t("agent.new.continue")}
                  </button>
                  <span className="text-xs text-fg-muted">{t("agent.new.minChars")}</span>
                </div>
              </div>
            </Section>
          )}

          {step === 2 && (
            <Section label={t("agent.new.questions")}>
              <div className="space-y-4">
                {questions.map((question, index) => (
                  <label key={`${index}-${question}`} className="block space-y-1.5">
                    <span className="block text-sm font-medium">{question}</span>
                    <textarea
                      value={answers[index] ?? ""}
                      onChange={(event) =>
                        setAnswers((list) =>
                          list.map((value, position) =>
                            position === index ? event.target.value : value,
                          ),
                        )
                      }
                      rows={2}
                      maxLength={1000}
                      placeholder={t("agent.new.answerPlaceholder")}
                      className="w-full resize-y rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field"
                    />
                  </label>
                ))}
                <p className="text-xs text-fg-muted">{t("agent.new.questionsHint")}</p>
                <ErrorText error={error} />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep(1);
                    }}
                    disabled={busy !== null}
                    className={secondaryButton}
                  >
                    {t("agent.new.back")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadDraft()}
                    disabled={busy !== null}
                    className={primaryButton}
                  >
                    {busy === "draft" ? t("agent.new.drafting") : t("agent.new.createDraft")}
                  </button>
                </div>
              </div>
            </Section>
          )}

          {step === 3 && (
            <>
              <Section label={t("agent.new.draft")}>
                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.common.name")}</span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={60}
                      className={fieldInput}
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.new.tagline")}</span>
                    <input
                      value={tagline}
                      onChange={(event) => setTagline(event.target.value)}
                      maxLength={60}
                      className={fieldInput}
                    />
                  </label>
                  <div className="space-y-1.5">
                    <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.new.color")}</span>
                    <div className="flex flex-wrap gap-2">
                      {PALETTE.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setColor(swatch)}
                          aria-label={t("agent.new.colorAria", { color: swatch })}
                          aria-pressed={color === swatch}
                          className={`h-8 w-8 rounded-full border-2 ${
                            color === swatch ? "border-fg" : "border-transparent"
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ))}
                    </div>
                  </div>
                  <FigurePicker figure={figure} color={color} onChange={setFigure} />
                  <div className="space-y-1.5">
                    <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.common.model")}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <ModelSelect
                        value={model}
                        providers={providers}
                        onChange={setModel}
                        label={t("agent.common.model")}
                        variant="field"
                        placement="down"
                      />
                      <EffortSelect
                        value={model}
                        providers={providers}
                        onChange={setModel}
                        variant="field"
                        placement="down"
                      />
                    </div>
                  </div>
                  {draft && draft.suggestions.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="block text-[0.8125rem] font-medium text-fg-muted">
                        {t("agent.new.suggestions")}
                      </span>
                      <ul className="flex flex-wrap gap-2">
                        {draft.suggestions.map((suggestion) => (
                          <li
                            key={suggestion}
                            className="rounded-full border border-stroke bg-pane px-3 py-1 text-xs text-fg-muted"
                          >
                            {suggestion}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Section>

              <Section label={t("agent.new.goals")}>
                <div className="space-y-4">
                  {goals.length === 0 && (
                    <p className="text-sm text-fg-muted">
                      {t("agent.new.goalsEmpty", { max: MAX_GOALS })}
                    </p>
                  )}
                  {goals.map((goal, index) => (
                    <div
                      key={index}
                      className="space-y-3 rounded-xl border border-stroke bg-pane p-3.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-medium">
                          {t("agent.new.goalNumber", { n: index + 1 })}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeGoal(index)}
                          className="text-sm text-fg-muted hover:text-fg"
                          aria-label={t("agent.new.removeGoalAria", { n: index + 1 })}
                        >
                          {t("agent.new.removeGoal")}
                        </button>
                      </div>
                      <label className="block space-y-1.5">
                        <span className="block text-[0.8125rem] font-medium text-fg-muted">{t("agent.new.goal")}</span>
                        <input
                          value={goal.title}
                          onChange={(event) => updateGoal(index, { title: event.target.value })}
                          maxLength={120}
                          className={fieldInput}
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="block text-[0.8125rem] font-medium text-fg-muted">
                          {t("agent.new.desiredOutcome")}
                        </span>
                        <textarea
                          value={goal.desired_outcome}
                          onChange={(event) =>
                            updateGoal(index, { desired_outcome: event.target.value })
                          }
                          rows={2}
                          maxLength={1000}
                          className="w-full resize-y rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="block text-[0.8125rem] font-medium text-fg-muted">
                          {t("agent.goals.nextStep")}
                        </span>
                        <textarea
                          value={goal.next_step}
                          onChange={(event) =>
                            updateGoal(index, { next_step: event.target.value })
                          }
                          rows={2}
                          maxLength={500}
                          className="w-full resize-y rounded-lg border border-stroke bg-field px-3 py-1.5 text-sm focus-field"
                        />
                      </label>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={addGoal}
                    disabled={goals.length >= MAX_GOALS}
                    className={`${secondaryButton} inline-flex items-center gap-1.5`}
                  >
                    <PlusIcon className="h-4 w-4" />
                    {t("agent.goals.add")}
                  </button>
                </div>
              </Section>

              <Section label={t("agent.new.instructions")}>
                <textarea
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  rows={18}
                  maxLength={50_000}
                  aria-label={t("agent.new.instructions")}
                  spellCheck={false}
                  className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-field p-3 font-mono text-sm leading-relaxed focus-field"
                />
              </Section>

              <ErrorText error={error} />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(2);
                  }}
                  disabled={busy !== null}
                  className={secondaryButton}
                >
                  {t("agent.new.back")}
                </button>
                <button
                  type="button"
                  onClick={() => void loadDraft()}
                  disabled={busy !== null}
                  className={secondaryButton}
                >
                  {busy === "draft" ? t("agent.new.drafting") : t("agent.new.redraft")}
                </button>
                <button
                  type="button"
                  onClick={() => void createAgent()}
                  disabled={busy !== null}
                  className={primaryButton}
                >
                  {busy === "create" ? t("agent.new.creating") : t("agent.new.create")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Abschnitt mit Überschrift. */
function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-fg-muted">{label}</h2>
      </div>
      <div className="rounded-2xl border border-stroke bg-card p-4">{children}</div>
    </section>
  );
}

/** Fehlermeldung, die auch Vorleseprogramme sofort melden. */
function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  );
}
