"use client";

import { useState } from "react";
import { api, type NewAgentPayload, type Provider } from "@/lib/api";
import { figureText, randomColor, randomFigure } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { BackButton } from "./BackButton";
import { Creature } from "./Creature";
import { DescribeStep } from "./new-bot/DescribeStep";
import { MAX_GOALS } from "./new-bot/GoalDrafts";
import { QuestionsStep } from "./new-bot/QuestionsStep";
import { ReviewStep, type BotDraft } from "./new-bot/ReviewStep";
import { OverlayWindow } from "./OverlayWindow";

type Props = {
  providers: Provider[];
  /** Ein anderer Bereich ist offen. Die Eingaben bleiben so lange erhalten. */
  hidden?: boolean;
  onClose: () => void;
  onCreated: (payload: NewAgentPayload) => Promise<unknown>;
};

/**
 * Neuer Bot in drei Schritten: beschreiben, Rückfragen beantworten, Entwurf prüfen. Gespeichert
 * wird erst ganz am Ende.
 */
export function NewAgentDialog({ providers, hidden = false, onClose, onCreated }: Props) {
  const { t } = useT();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  // Aussehen per Zufall, damit nicht jeder neue Bot gleich aussieht. Es bleibt über alle Schritte.
  const [bot, setBot] = useState<BotDraft>(() => ({
    name: "",
    tagline: "",
    color: randomColor(),
    figure: randomFigure(),
    instructions: "",
    goals: [],
    model: { provider: providers[0]?.key ?? "opencode", model: "", effort: null },
  }));
  const [busy, setBusy] = useState<"questions" | "draft" | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Jede Anfrage läuft hierüber: nie zwei gleichzeitig, Fehler werden angezeigt.
  async function run(kind: NonNullable<typeof busy>, action: () => Promise<void>) {
    if (busy !== null) return;
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // Schritt 1 zu 2: Die KI stellt Rückfragen.
  const loadQuestions = () =>
    run("questions", async () => {
      const data = await api.agentQuestions(description.trim());
      setQuestions(data.questions);
      setAnswers(data.questions.map(() => ""));
      setCurrent(0);
      setStep(2);
    });

  // Schritt 2 zu 3: Aus den Antworten wird ein Entwurf, den man noch ändern kann.
  const loadDraft = () =>
    run("draft", async () => {
      const { name, tagline, instructions, goals } = await api.draftAgent(
        description.trim(),
        questions.map((question, index) => ({ question, answer: answers[index].trim() })),
      );
      setBot((old) => ({ ...old, name, tagline, instructions, goals: goals.slice(0, MAX_GOALS) }));
      setStep(3);
    });

  // Ganz leere Ziele werden weggelassen. Halb ausgefüllte sind ein Fehler, damit nichts verloren
  // geht.
  function createAgent() {
    const name = bot.name.trim();
    const tagline = bot.tagline.trim();
    if (!name || !tagline || !bot.instructions.trim()) {
      setError(t("agent.new.required"));
      return;
    }
    const goals = bot.goals
      .map((goal) => ({
        title: goal.title.trim(),
        desired_outcome: goal.desired_outcome.trim(),
        next_step: goal.next_step.trim(),
      }))
      .filter((goal) => goal.title || goal.desired_outcome || goal.next_step);
    if (goals.some((goal) => !goal.title || !goal.desired_outcome || !goal.next_step)) {
      setError(t("agent.new.goalsRequired"));
      return;
    }
    void run("create", async () => {
      await onCreated({ ...bot, name, tagline, goals, figure: figureText(bot.figure) });
      onClose();
    });
  }

  // Bei den Rückfragen geht es zuerst zur vorigen Frage und erst dann zur Beschreibung.
  function goBack() {
    setError(null);
    if (step === 3) setStep(2);
    else if (current > 0) setCurrent(current - 1);
    else setStep(1);
  }

  if (hidden) return null;
  const picture = (
    <Creature
      figure={bot.figure}
      color={bot.color}
      working={busy === "draft"}
      className="h-28 w-28"
    />
  );
  return (
    <OverlayWindow
      label={t("agent.new.title")}
      onClose={onClose}
      width="max-w-[52rem]"
      scrollKey={`${step}-${current}`}
    >
      <div className="relative">
        {step > 1 && (
          <BackButton onClick={goBack} disabled={busy !== null} className="absolute top-0 left-0">
            {t("agent.new.back")}
          </BackButton>
        )}
        {step === 1 && (
          <DescribeStep
            value={description}
            busy={busy !== null}
            error={error}
            onChange={setDescription}
            onNext={() => void loadQuestions()}
          />
        )}
        {step === 2 && (
          <QuestionsStep
            picture={picture}
            questions={questions}
            answers={answers}
            current={current}
            busy={busy !== null}
            error={error}
            onAnswer={(value) =>
              setAnswers((list) => list.map((old, index) => (index === current ? value : old)))
            }
            onOpen={(index) => {
              setError(null);
              setCurrent(index);
            }}
            onDone={() => void loadDraft()}
          />
        )}
        {step === 3 && (
          <ReviewStep
            picture={picture}
            bot={bot}
            providers={providers}
            busy={busy === "questions" ? null : busy}
            error={error}
            onChange={(patch) => setBot((old) => ({ ...old, ...patch }))}
            onCreate={createAgent}
            onRedraft={() => void loadDraft()}
          />
        )}
      </div>
    </OverlayWindow>
  );
}
