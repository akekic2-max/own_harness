import type { ReactNode } from "react";
import { usePreferences } from "@/lib/preferences";
import { isSendKey } from "@/lib/sendKey";
import { StatusLine } from "../goals/StatusLine";
import { StepHead } from "./StepHead";

/**
 * Eine Frage mit einem Eingabefeld, mitten auf der Seite wie im leeren Chat. Beschreiben und
 * Rückfragen sehen dadurch gleich aus.
 */
export function AskPage({
  step,
  picture,
  title,
  hint,
  value,
  placeholder,
  maxLength,
  button,
  note,
  blocked = false,
  busyText,
  error,
  onChange,
  onNext,
  children,
}: {
  step: number;
  picture: ReactNode;
  title: string;
  hint: string;
  value: string;
  placeholder: string;
  maxLength: number;
  button: string;
  /** Kurzer Hinweis neben dem Knopf, etwa warum es noch nicht weitergeht. */
  note?: string;
  blocked?: boolean;
  /** Was die KI gerade tut. Solange ist das Feld gesperrt. */
  busyText?: string;
  error: string | null;
  onChange: (value: string) => void;
  onNext: () => void;
  children?: ReactNode;
}) {
  const { prefs } = usePreferences();
  const locked = blocked || Boolean(busyText);

  function onKeyDown(event: React.KeyboardEvent) {
    if (!isSendKey(event, prefs.sendKey)) return;
    event.preventDefault();
    // Eine gehaltene Taste würde sonst die nächsten Fragen gleich mit überspringen.
    if (!locked && !event.repeat) onNext();
  }

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-9rem)] max-w-[42rem] flex-col justify-center">
      <StepHead step={step} picture={picture}>
        <h1 className="mt-1 text-3xl leading-tight font-semibold wrap-anywhere">{title}</h1>
        <p className="mt-1.5 text-base text-balance text-fg-muted">{hint}</p>
      </StepHead>
      <div className="mt-8 rounded-3xl border border-stroke bg-raised p-2 shadow-composer focus-within:border-stroke-strong">
        <textarea
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          rows={3}
          maxLength={maxLength}
          readOnly={Boolean(busyText)}
          placeholder={placeholder}
          aria-label={title}
          className="field-sizing-content block max-h-80 min-h-24 w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-base leading-relaxed outline-none placeholder:text-fg-subtle"
        />
        <div className="flex items-center justify-between gap-3 p-1 pl-3.5">
          {busyText ? (
            <StatusLine text={busyText} />
          ) : (
            <span className="text-xs text-fg-muted">{note}</span>
          )}
          <button
            type="button"
            onClick={onNext}
            disabled={locked}
            className="btn-primary rounded-full! px-5!"
          >
            {button}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-center text-sm text-danger">
          {error}
        </p>
      )}
      {children}
    </div>
  );
}
