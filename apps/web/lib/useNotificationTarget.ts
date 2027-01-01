"use client";

import { useEffect, useRef } from "react";
import { renewNotifying } from "./notifications";
import type { Place } from "./useTabs";

/** Öffnet den Chat, dessen Mitteilung angetippt wurde. `ready` ist wahr, sobald die App Chats zeigen kann. */
export function useNotificationTarget(ready: boolean, onOpen: (place: Place) => void) {
  const open = useRef(onOpen);
  open.current = onOpen;

  useEffect(() => {
    if (!ready) return;
    renewNotifying().catch(() => {}); // Beim nächsten Start gibt es einen neuen Versuch.

    // War die App zu, steht der Chat in der Adresse. Danach verschwindet er dort, sonst öffnete ihn jedes
    // Neuladen wieder.
    const wanted = new URLSearchParams(window.location.search).get("open");
    if (wanted) {
      window.history.replaceState(null, "", window.location.pathname);
      open.current(JSON.parse(wanted) as Place);
    }

    const onMessage = ({ data }: MessageEvent<{ open?: Place }>) => {
      if (data.open) open.current(data.open);
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => navigator.serviceWorker?.removeEventListener("message", onMessage);
  }, [ready]);
}
