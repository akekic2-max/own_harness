import type { KeyboardEvent } from "react";
import type { Preferences } from "./preferences";

/** Ob dieser Tastendruck absendet: je nach Einstellung Enter oder Strg+Enter. */
export function isSendKey(event: KeyboardEvent, sendKey: Preferences["sendKey"]): boolean {
  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return false;
  return sendKey === "enter" || event.ctrlKey || event.metaKey;
}
