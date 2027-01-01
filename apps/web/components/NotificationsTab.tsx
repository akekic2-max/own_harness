"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { canNotify, isNotifying, startNotifying, stopNotifying } from "@/lib/notifications";
import { settingsHeading } from "./ui";

/** Schaltet die Mitteilungen auf diesem Gerät ein und aus. */
export function NotificationsTab() {
  const { t } = useT();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    isNotifying().then(setOn, () => setOn(false));
  }, []);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      if (on) await stopNotifying();
      else if (!(await startNotifying())) setError(t("common.notifications.denied"));
    } catch (failure) {
      setError((failure as Error).message);
    }
    setOn(await isNotifying());
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <h3 className={settingsHeading}>{t("common.settings.tab.notifications")}</h3>
      <p className="text-sm text-fg-muted">{t("common.notifications.hint")}</p>
      {canNotify() ? (
        <button className="btn-secondary" disabled={on === null || busy} onClick={() => void toggle()}>
          {t(on ? "common.notifications.stop" : "common.notifications.start")}
        </button>
      ) : (
        <p className="text-sm text-fg-muted">{t("common.notifications.unavailable")}</p>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
