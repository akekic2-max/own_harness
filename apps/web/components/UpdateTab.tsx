"use client";

import { useEffect, useState } from "react";
import type { UpdatePlace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { useUpdate } from "@/lib/useUpdate";
import { RefreshIcon } from "./Icons";

/** Updates für dieses Gerät und, wenn der Admin mit einem Server verbunden ist, auch für diesen. */
export function UpdateTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold">{t("common.settings.tab.update")}</h3>
      <UpdateCard place="device" />
      {me.team && me.is_admin && <UpdateCard place="server" />}
    </div>
  );
}

/** Zeigt die installierte Version, ob es eine neuere gibt, und den passenden Knopf. */
function UpdateCard({ place }: { place: UpdatePlace }) {
  const { t, locale } = useT();
  const { status, error, finished, refresh, start } = useUpdate(place);
  if (status === undefined) return null;
  const day = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="rounded-xl border border-stroke bg-card p-4">
      <p className="text-sm font-semibold">{t(`common.update.${place}`)}</p>
      {!status ? (
        <CheckForUpdates text={t("common.update.unknown")} onSearch={refresh} />
      ) : !status.managed ? (
        <p className="mt-1 text-sm text-fg-muted">{t("common.update.unmanaged")}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-fg-muted">
            {t("common.update.installed", { date: day(status.date) })}
          </p>
          {status.phase !== "idle" ? (
            <p role="status" className="mt-3 flex items-center gap-2 text-sm">
              <RefreshIcon className="h-4 w-4 animate-spin" />
              {t(`common.update.${status.phase}`)}
            </p>
          ) : finished ? (
            <Finished place={place} />
          ) : (
            <Idle status={status} day={day} onSearch={refresh} onStart={() => void start()} />
          )}
          {(error ?? status.error) && (
            <p role="alert" className="mt-3 text-sm text-danger">{error ?? status.error}</p>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Nach dem Update dieses Geräts ist die Oberfläche auf dem Bildschirm noch die alte. Darum lädt sie von selbst
 * neu. Das eigene Fenster der App startet sogar ganz neu, siehe apps/desktop/newVersion.js.
 */
function Finished({ place }: { place: UpdatePlace }) {
  const { t } = useT();
  useEffect(() => {
    if (place === "device") window.location.reload();
  }, [place]);
  return (
    <div className="mt-3 space-y-3">
      <p role="status" className="text-sm text-success">{t("common.update.done")}</p>
      <button className="btn-primary" onClick={() => window.location.reload()}>
        {t("common.update.reload")}
      </button>
    </div>
  );
}

/** Gibt es etwas Neues, lässt es sich hier installieren. Sonst lässt sich danach suchen. */
function Idle(props: {
  status: { available: boolean | null; latest_date: string | null };
  day: (iso: string) => string;
  onSearch: () => Promise<unknown>;
  onStart: () => void;
}) {
  const { t } = useT();
  const { available, latest_date } = props.status;
  if (!available || !latest_date) {
    const text = t(available === null ? "common.update.unknown" : "common.update.current");
    return <CheckForUpdates text={text} onSearch={props.onSearch} />;
  }
  return (
    <div className="mt-3 space-y-3">
      <p className="text-sm">{t("common.update.available", { date: props.day(latest_date) })}</p>
      <button className="btn-primary" onClick={props.onStart}>{t("common.update.start")}</button>
      <p className="text-sm text-fg-muted">{t("common.update.hint")}</p>
    </div>
  );
}

/** Der Knopf ist immer da, auch wenn gerade nichts Neues bekannt ist. */
function CheckForUpdates({ text, onSearch }: { text: string; onSearch: () => Promise<unknown> }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  async function search() {
    setBusy(true);
    await onSearch();
    setBusy(false);
  }
  return (
    <div className="mt-3 space-y-3">
      <p role="status" className="text-sm">{text}</p>
      <button className="btn-secondary" disabled={busy} onClick={() => void search()}>
        {t("common.update.check")}
      </button>
    </div>
  );
}
