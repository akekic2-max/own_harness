import type { KeyboardEvent } from "react";

/** Escape beendet nur, was gerade offen ist. Ohne das Anhalten ginge auch das Fenster darum zu, samt Eingabe. */
export const onEscape = (close: () => void) => (event: KeyboardEvent) => {
  if (event.key !== "Escape") return;
  event.stopPropagation();
  close();
};
