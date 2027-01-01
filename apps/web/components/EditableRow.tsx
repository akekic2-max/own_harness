"use client";

import { useState, type ReactNode } from "react";
import { PencilIcon, TrashIcon } from "./Icons";

// Die Knöpfe liegen über dem Ende der Zeile. Platz bekommen sie erst, wenn sie zu sehen sind, sonst wären
// Namen früher abgeschnitten als nötig. Wann das ist, steht bei `row-active` in globals.css.
export const roomForActions = "row-active:pr-16";

/** Zeile einer Liste mit Knöpfen zum Bearbeiten und Löschen. */
export function ActionRow(props: {
  editLabel: string;
  deleteLabel: string;
  onEdit: () => void;
  /** Fehlt, wenn die Person nicht löschen darf. */
  onDelete?: () => void;
  children: ReactNode;
}) {
  const button = "rounded-md p-1.5 text-fg-muted hover:bg-hover";
  return (
    <li className="group relative flex items-center">
      {props.children}
      {/* Unsichtbare Knöpfe sollen keinen Klick abfangen, der der Zeile gilt. */}
      <span className="pointer-events-none absolute right-2 flex opacity-0 transition-opacity row-active:pointer-events-auto row-active:opacity-100">
        <button
          type="button"
          onClick={props.onEdit}
          aria-label={props.editLabel}
          title={props.editLabel}
          className={`${button} hover:text-fg`}
        >
          <PencilIcon />
        </button>
        {props.onDelete && (
          <button
            type="button"
            onClick={props.onDelete}
            aria-label={props.deleteLabel}
            title={props.deleteLabel}
            className={`${button} hover:text-danger`}
          >
            <TrashIcon />
          </button>
        )}
      </span>
    </li>
  );
}

/** Eine Zeile, die sich an Ort und Stelle umbenennen lässt. */
export function RenamableRow(props: {
  title: string;
  inputLabel: string;
  renameLabel: string;
  deleteLabel: string;
  onRename: (title: string) => void;
  onDelete: () => void;
  /** Baut die Zeile selbst. */
  children: (startEditing: () => void) => ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const startEditing = () => setDraft(props.title);

  // Enter und Verlassen des Feldes speichern, Escape verwirft.
  function finish(save: boolean) {
    const title = draft?.trim();
    setDraft(null);
    if (save && title && title !== props.title) props.onRename(title);
  }

  if (draft !== null) {
    return (
      <li>
        <input
          autoFocus
          value={draft}
          maxLength={80}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key === "Enter") finish(true);
            if (event.key !== "Escape") return;
            // Escape gilt nur dem Feld, nicht dem Menü oder Fenster darum.
            event.stopPropagation();
            finish(false);
          }}
          aria-label={props.inputLabel}
          className="focus-field h-11 w-full rounded-xl border border-stroke bg-raised px-3 text-base"
        />
      </li>
    );
  }
  return (
    <ActionRow
      editLabel={props.renameLabel}
      deleteLabel={props.deleteLabel}
      onEdit={startEditing}
      onDelete={props.onDelete}
    >
      {props.children(startEditing)}
    </ActionRow>
  );
}
