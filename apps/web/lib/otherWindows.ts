import { CONNECTION, ownUrl, type AgentConnection } from "./connection";
import { stopRemembering } from "./perPc";

/**
 * Wechselt ein anderes Fenster den PC, zieht dieses nach. Die Verbindung gilt für alle Fenster, sonst fragte
 * dieses den neuen PC nach Chats vom alten. Liefert, wie man das Mithören beendet.
 */
export function followOtherWindows(): () => void {
  const urlIn = (value: string | null) =>
    value ? (JSON.parse(value) as AgentConnection).url : ownUrl();
  const onStorage = (event: StorageEvent) => {
    if (event.key !== CONNECTION || urlIn(event.oldValue) === urlIn(event.newValue)) return;
    stopRemembering();
    window.location.reload();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
