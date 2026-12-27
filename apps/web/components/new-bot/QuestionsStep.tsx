import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { AskPage } from "./AskPage";

/** Schritt 2: immer nur eine Rückfrage auf einmal. Die Punkte zeigen, wie viele es sind. */
export function QuestionsStep({
  picture,
  questions,
  answers,
  current,
  busy,
  error,
  onAnswer,
  onOpen,
  onDone,
}: {
  picture: ReactNode;
  questions: string[];
  answers: string[];
  current: number;
  busy: boolean;
  error: string | null;
  onAnswer: (value: string) => void;
  onOpen: (index: number) => void;
  onDone: () => void;
}) {
  const { t } = useT();
  const last = current === questions.length - 1;
  const next = answers[current].trim() ? t("agent.new.continue") : t("agent.new.skip");
  return (
    <AskPage
      // Jede Frage bekommt ein eigenes Feld, damit man sofort weitertippen kann.
      key={current}
      step={2}
      picture={picture}
      title={questions[current]}
      hint={t("agent.new.questionsHint")}
      value={answers[current]}
      placeholder={t("agent.new.answerPlaceholder")}
      maxLength={1000}
      button={last ? t("agent.new.createDraft") : next}
      busyText={busy ? t("agent.new.drafting") : undefined}
      error={error}
      onChange={onAnswer}
      onNext={() => (last ? onDone() : onOpen(current + 1))}
    >
      <div className="mt-4 flex items-center justify-center">
        {/* Bei nur einer Frage gibt es nichts zu wechseln. */}
        {questions.length > 1 &&
          questions.map((question, index) => (
            <button
              key={index}
              type="button"
              disabled={busy}
              onClick={() => onOpen(index)}
              aria-label={t("agent.new.questionOf", { n: index + 1, total: questions.length })}
              title={question}
              aria-current={index === current ? "step" : undefined}
              className="group px-1 py-2"
            >
              <span
                className={`block h-2 rounded-full bg-primary ${
                  index === current ? "w-6" : "w-2 opacity-25 group-hover:opacity-60"
                }`}
              />
            </button>
          ))}
      </div>
    </AskPage>
  );
}
