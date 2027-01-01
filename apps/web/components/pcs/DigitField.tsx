"use client";

const LENGTH = 6;

/**
 * Sechs Kästchen für den kurzen Code. Dahinter steckt ein einziges unsichtbares Feld, so klappen Einfügen,
 * Löschen und Vorlesen wie gewohnt.
 */
export function DigitField(props: { label: string; value: string; onChange: (value: string) => void }) {
  const cursor = Math.min(props.value.length, LENGTH - 1);
  return (
    <label className="block text-sm font-medium">
      {props.label}
      <span className="group relative mt-2 flex w-fit gap-2.5">
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={props.value}
          onChange={(event) => props.onChange(event.target.value.replace(/\D/g, "").slice(0, LENGTH))}
          className="absolute inset-0 w-full cursor-text opacity-0"
        />
        {Array.from({ length: LENGTH }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={`flex h-15.5 w-13.5 items-center justify-center rounded-2xl bg-field text-3xl font-semibold ${
              index === cursor ? "group-focus-within:ring-2 group-focus-within:ring-fg group-focus-within:ring-inset" : ""
            }`}
          >
            {props.value[index]}
          </span>
        ))}
      </span>
    </label>
  );
}
