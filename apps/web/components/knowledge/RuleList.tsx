import { Entry } from "./Entry";

/** The rules as numbered cards. */
export function RuleList({ rules }: { rules: string[] }) {
  return (
    <ol className="stagger space-y-3">
      {rules.map((rule, index) => (
        <li key={index} className="tint-card flex gap-4 rounded-2xl px-5 py-4">
          <span
            aria-hidden
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pane text-xs font-semibold text-fg-muted tabular-nums"
          >
            {index + 1}
          </span>
          <Entry text={rule} />
        </li>
      ))}
    </ol>
  );
}
