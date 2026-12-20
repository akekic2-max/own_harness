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
import { CloseIcon, PlusIcon } from "./Icons";
import { EffortSelect } from "./EffortSelect";
import { ModelSelect } from "./ModelSelect";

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

const EXAMPLES: { label: string; text: string }[] = [
  {
    label: "Newsletter schreiben",
    text: "Schreibt unseren monatlichen Newsletter für Bestandskunden, freundlich und kurz, und schlägt Betreffzeilen vor.",
  },
  {
    label: "Kundenanfragen beantworten",
    text: "Beantwortet Kundenanfragen zu unseren Produkten freundlich und verweist bei Problemen an den Support.",
  },
  {
    label: "LinkedIn-Posts planen",
    text: "Plant unsere LinkedIn-Posts für die nächsten zwei Wochen und schreibt gleich die Texte.",
  },
];

const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "1 Beschreiben" },
  { step: 2, label: "2 Rückfragen" },
  { step: 3, label: "3 Prüfen" },
];

const primaryButton =
  "shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "shrink-0 rounded-lg border border-stroke px-3 py-1.5 text-sm hover:bg-hover disabled:opacity-50";
const fieldInput =
  "w-full rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted";

const MAX_GOALS = 5;
const emptyGoal = (): GoalDraft => ({ title: "", desired_outcome: "", next_step: "" });

export function NewAgentDialog({ providers, onClose, onCreated }: Props) {
  const [step, setStep] = useState<Step>(1);
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [draft, setDraft] = useState<AgentDraft | null>(null);
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [color, setColor] = useState(PALETTE[0]);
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

  async function createAgent() {
    if (!draft || busy !== null) return;
    const trimmedName = name.trim();
    const trimmedTagline = tagline.trim();
    if (!trimmedName || !trimmedTagline || !instructions.trim()) {
      setError("Bitte Name, Kurzbeschreibung und Anweisungen ausfüllen.");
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
      setError("Bitte bei jedem Ziel alle drei Felder ausfüllen oder leere Ziele entfernen.");
      return;
    }
    setBusy("create");
    setError(null);
    try {
      await onCreated({
        name: trimmedName,
        tagline: trimmedTagline,
        color,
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
  const bannerGradient = `linear-gradient(120deg, color-mix(in srgb, ${bannerColor} 55%, black) 0%, color-mix(in srgb, ${bannerColor} 25%, black) 60%, color-mix(in srgb, ${bannerColor} 40%, black) 100%)`;

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label="Neuer Bot"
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
        <h1 className="mt-3 text-2xl font-semibold">Neuer Bot</h1>
        <p className="mt-1 text-sm text-fg-muted" aria-label="Fortschritt">
          {STEPS.map((entry, index) => (
            <span key={entry.step}>
              {index > 0 && " · "}
              <span className={entry.step === step ? "font-medium text-fg" : undefined}>
                {entry.label}
              </span>
            </span>
          ))}
        </p>

        <div className="mt-6 space-y-6">
          {step === 1 && (
            <Section label="Beschreibung">
              <div className="space-y-3">
                <h2 className="text-base font-medium">Was soll der Bot für dich tun?</h2>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={5}
                  maxLength={2000}
                  placeholder="Schreibt unseren monatlichen Newsletter für Bestandskunden, freundlich und kurz, und schlägt Betreffzeilen vor."
                  aria-label="Was soll der Bot für dich tun?"
                  className="min-h-[140px] w-full resize-y rounded-xl border border-stroke bg-pane p-3 text-sm leading-relaxed outline-none focus:border-fg-muted"
                />
                <div className="flex flex-wrap gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example.label}
                      type="button"
                      onClick={() => setDescription(example.text)}
                      title={example.text}
                      className="rounded-full border border-stroke bg-pane px-3 py-1 text-xs text-fg-muted hover:bg-hover hover:text-fg"
                    >
                      {example.label}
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
                    {busy === "questions" ? "Ich überlege Rückfragen …" : "Weiter"}
                  </button>
                  <span className="text-xs text-fg-muted">Mindestens 20 Zeichen.</span>
                </div>
              </div>
            </Section>
          )}

          {step === 2 && (
            <Section label="Rückfragen">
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
                      placeholder="Antwort (optional)"
                      className="w-full resize-y rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted"
                    />
                  </label>
                ))}
                <p className="text-xs text-fg-muted">
                  Unklar? Lass Felder leer – die KI trifft dann sinnvolle Annahmen.
                </p>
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
                    Zurück
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadDraft()}
                    disabled={busy !== null}
                    className={primaryButton}
                  >
                    {busy === "draft" ? "Ich schreibe die Anweisungen …" : "Entwurf erstellen"}
                  </button>
                </div>
              </div>
            </Section>
          )}

          {step === 3 && (
            <>
              <Section label="Entwurf">
                <div className="space-y-4">
                  <label className="block space-y-1.5">
                    <span className="block text-sm text-fg-muted">Name</span>
                    <input
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={60}
                      className={fieldInput}
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="block text-sm text-fg-muted">Kurzbeschreibung</span>
                    <input
                      value={tagline}
                      onChange={(event) => setTagline(event.target.value)}
                      maxLength={60}
                      className={fieldInput}
                    />
                  </label>
                  <div className="space-y-1.5">
                    <span className="block text-sm text-fg-muted">Farbe</span>
                    <div className="flex flex-wrap gap-2">
                      {PALETTE.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          onClick={() => setColor(swatch)}
                          aria-label={`Farbe ${swatch}`}
                          aria-pressed={color === swatch}
                          className={`h-8 w-8 rounded-full border-2 ${
                            color === swatch ? "border-fg" : "border-transparent"
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-sm text-fg-muted">Modell</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <ModelSelect
                        value={model}
                        providers={providers}
                        onChange={setModel}
                        label="Modell"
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
                      <span className="block text-sm text-fg-muted">Beispielaufträge</span>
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

              <Section label="Ziele">
                <div className="space-y-4">
                  {goals.length === 0 && (
                    <p className="text-sm text-fg-muted">
                      Noch keine Ziele. Du kannst bis zu {MAX_GOALS} Ziele hinzufügen.
                    </p>
                  )}
                  {goals.map((goal, index) => (
                    <div
                      key={index}
                      className="space-y-3 rounded-xl border border-stroke bg-pane px-3 py-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-medium">Ziel {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => removeGoal(index)}
                          className="text-sm text-fg-muted hover:text-fg"
                          aria-label={`Ziel ${index + 1} entfernen`}
                        >
                          Ziel entfernen
                        </button>
                      </div>
                      <label className="block space-y-1.5">
                        <span className="block text-sm text-fg-muted">Ziel</span>
                        <input
                          value={goal.title}
                          onChange={(event) => updateGoal(index, { title: event.target.value })}
                          maxLength={120}
                          className={fieldInput}
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="block text-sm text-fg-muted">
                          Gewünschtes Ergebnis (woran erkennt man, dass es erreicht ist?)
                        </span>
                        <textarea
                          value={goal.desired_outcome}
                          onChange={(event) =>
                            updateGoal(index, { desired_outcome: event.target.value })
                          }
                          rows={2}
                          maxLength={1000}
                          className="w-full resize-y rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="block text-sm text-fg-muted">Nächster Schritt</span>
                        <textarea
                          value={goal.next_step}
                          onChange={(event) =>
                            updateGoal(index, { next_step: event.target.value })
                          }
                          rows={2}
                          maxLength={500}
                          className="w-full resize-y rounded-lg border border-stroke bg-pane px-3 py-1.5 text-sm outline-none focus:border-fg-muted"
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
                    Ziel hinzufügen
                  </button>
                </div>
              </Section>

              <Section label="Anweisungen (instructions.md)">
                <textarea
                  value={instructions}
                  onChange={(event) => setInstructions(event.target.value)}
                  rows={18}
                  maxLength={50_000}
                  aria-label="Anweisungen (instructions.md)"
                  spellCheck={false}
                  className="min-h-[40vh] w-full resize-y rounded-xl border border-stroke bg-pane p-3 font-mono text-sm leading-relaxed outline-none focus:border-fg-muted"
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
                  Zurück
                </button>
                <button
                  type="button"
                  onClick={() => void loadDraft()}
                  disabled={busy !== null}
                  className={secondaryButton}
                >
                  {busy === "draft" ? "Ich schreibe die Anweisungen …" : "Neu entwerfen"}
                </button>
                <button
                  type="button"
                  onClick={() => void createAgent()}
                  disabled={busy !== null}
                  className={primaryButton}
                >
                  {busy === "create" ? "Erstellt …" : "Bot erstellen"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm text-fg-muted">{label}</h2>
      </div>
      <div className="rounded-2xl border border-stroke bg-card px-4 py-3.5">{children}</div>
    </section>
  );
}

function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
      {error}
    </p>
  );
}
