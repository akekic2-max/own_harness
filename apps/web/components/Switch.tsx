/** Schalter für an und aus. */
export function Switch(props: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      onClick={props.onToggle}
      disabled={props.disabled}
      className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 disabled:opacity-50 ${
        props.on ? "bg-success" : "bg-switch-off"
      }`}
    >
      <span
        className={`h-6 w-6 rounded-full bg-white shadow-control transition-transform ${
          props.on ? "translate-x-5" : ""
        }`}
      />
    </button>
  );
}
