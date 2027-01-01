"use client";

import { useT } from "@/lib/i18n";
import { MoreIcon } from "./Icons";
import { useFloatingMenu } from "./useFloatingMenu";
import { iconButton } from "./ui";

/** Ein Eintrag im Menü. `hint` erklärt ihn, wenn der Name allein nicht reicht. */
export type MoreEntry = { label: string; hint?: string; disabled?: boolean; onClick: () => void };

/** Die drei Punkte oben in der Vorschau. Dahinter liegt, was man seltener braucht als Erlauben und Ablehnen. */
export function ApprovalMore({ entries }: { entries: MoreEntry[] }) {
  const { t } = useT();
  const { root, button, open, position, show, close, onEscape } = useFloatingMenu("down");
  return (
    <div ref={root} onKeyDown={onEscape}>
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : show())}
        aria-label={t("chat.approval.more")}
        aria-expanded={open}
        title={t("chat.approval.more")}
        className={iconButton}
      >
        <MoreIcon className="h-5 w-5 stroke-[3]" />
      </button>
      {position && (
        <div
          style={position}
          className="fixed z-50 w-72 max-w-[calc(100vw-2rem)] animate-pop overflow-y-auto rounded-2xl bg-raised p-1.5 shadow-pop"
        >
          {entries.map((entry) => (
            <button
              key={entry.label}
              type="button"
              disabled={entry.disabled}
              onClick={() => {
                close();
                entry.onClick();
              }}
              className="block w-full rounded-lg px-3 py-2.5 text-left hover:bg-hover disabled:opacity-45"
            >
              <span className="block font-medium">{entry.label}</span>
              {entry.hint && <span className="block text-sm text-fg-muted">{entry.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
