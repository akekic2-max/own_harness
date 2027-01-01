"use client";

import { useState } from "react";
import type { UpdatePlace } from "@/lib/api";
import { isOpenedRemotely } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { currentPc, isAgentElsewhere, usesOtherPc } from "@/lib/pcs";
import { useMe } from "@/lib/me";
import { useUpdate } from "@/lib/useUpdate";
import { RefreshIcon } from "./Icons";
import { settingsHeading } from "./ui";

/**
 * Updates für dieses Gerät und, wenn die Bots auf einem anderen PC oder Server laufen, auch für diesen. Auf dem Handy ist
 * nichts installiert, dort geht es nur um das Gerät, auf dem die Bots laufen.
 */
export function UpdateTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-4">
      <h3 className={settingsHeading}>{t("common.settings.tab.update")}</h3>
      {!isOpenedRemotely() && <UpdateCard place="device" />}
      {(me.team || isAgentElsewhere()) && me.is_admin && <UpdateCard place="server" />}
    </div>
  );
}

/** Zeigt die installierte Version, ob es eine neuere gibt, und den passenden Knopf. */
function UpdateCard({ place }: { place: UpdatePlace }) {
  const { t, locale } = useT();
  const { team } = useMe();
  const { status, error, finished, refresh, start } = useUpdate(place);
  if (status === undefined) return null;
  const onPc = place === "server" && !team && usesOtherPc();
  const title = onPc ? currentPc().name : t(`common.update.${place}`);
  const day = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <section className="rounded-2xl surface p-4">
      <p className="text-sm font-semibold">{title}</p>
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
            <Finished />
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

/** Nur zu sehen, wenn die Seite nach dem Update nicht von selbst neu lädt, siehe useUpdate. */
function Finished() {
  const { t } = useT();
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
