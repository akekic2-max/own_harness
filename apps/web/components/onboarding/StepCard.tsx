import type { ReactNode } from "react";

/** One onboarding step: a headline, a short explanation and what to do. */
export function StepCard(props: { title: string; text?: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-lg animate-rise rounded-2xl border border-stroke bg-raised p-7 shadow-pane">
        <h1 className="text-2xl font-semibold">{props.title}</h1>
        {props.text && <p className="mt-2 text-sm text-fg-muted">{props.text}</p>}
        {props.children && <div className="mt-6 flex flex-wrap gap-3">{props.children}</div>}
      </div>
    </main>
  );
}

/** A labelled text field in the onboarding and the settings. */
export function Field(props: {
  label: string;
  value: string;
  placeholder?: string;
  secret?: boolean;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block w-full text-sm font-medium">
      {props.label}
      <input
        type={props.secret ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        required
        maxLength={props.maxLength}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(event) => props.onChange(event.target.value)}
        className="focus-field mt-1.5 w-full rounded-lg border border-transparent bg-field px-3 py-2 text-sm font-normal"
      />
    </label>
  );
}
