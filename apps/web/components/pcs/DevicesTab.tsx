"use client";

import { useState } from "react";
import { api, type AgentError, type ShownCode } from "@/lib/api";
import { connection, isOpenedRemotely, switchAgent } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { currentPc, isThisPc, listPcs, removePc, switchTo, usesOtherPc, type Pc } from "@/lib/pcs";
import { PcIcon } from "../Icons";
import { ProblemNote } from "../ProblemNote";
import { settingsHeading } from "../ui";
import { AddPcDialog } from "./AddPcDialog";

/** Welche PCs diese App kennt, und der Code, mit dem ein anderer PC an diese Bots kommt. */
export function DevicesTab() {
  const { t } = useT();
  const me = useMe();
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className={settingsHeading}>{t(isOpenedRemotely() ? "pcs.devices.tab" : "pcs.title")}</h3>
        {isOpenedRemotely() ? <OpenedRemotely /> : <KnownPcs />}
        {me.team && (
          <p className="text-sm text-fg-muted">{t("onboarding.connection.person", { name: me.name })}</p>
        )}
      </section>
      <ShareCode />
    </div>
  );
}

// Auf dem Handy gehört die Seite fest zu einem Agent. Dort lässt sich nur der Zugangscode neu eingeben.
function OpenedRemotely() {
  const { t } = useT();
  return (
    <>
      <p className="text-sm text-fg-muted">{t("onboarding.connection.remote", { address: connection().url })}</p>
      <button className="btn-secondary" onClick={switchAgent}>
        {t("onboarding.connection.change")}
      </button>
    </>
  );
}

/** Die Liste der PCs, in schmalen Fenstern auch zum Wechseln. Entfernen lässt sich jeder, außer diesem und dem gerade benutzten. */
function KnownPcs() {
  const { t } = useT();
  const [pcs, setPcs] = useState(listPcs);
  const [adding, setAdding] = useState(false);
  const now = connection().url;

  function remove(pc: Pc) {
    if (!window.confirm(t("pcs.confirmRemove", { name: pc.name }))) return;
    removePc(pc);
    setPcs(listPcs());
  }

  return (
    <>
      <ul className="space-y-2">
        {pcs.map((pc) => (
          <li key={pc.url} className="flex items-center gap-3.5 rounded-2xl surface px-4 py-3">
            <PcIcon className="h-6 w-6 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{pc.name || t("pcs.this")}</p>
              <p className="truncate text-sm text-fg-muted">{isThisPc(pc) ? t("pcs.this.text") : pc.url}</p>
            </div>
            {pc.url !== now && (
              <button type="button" className="btn-secondary" onClick={() => switchTo(pc)}>
                {t("pcs.switchHere")}
              </button>
            )}
            {!isThisPc(pc) && pc.url !== now && (
              <button
                type="button"
                className="btn-quiet"
                aria-label={t("pcs.removeAria", { name: pc.name })}
                onClick={() => remove(pc)}
              >
                {t("pcs.remove")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
        {t("pcs.add")}
      </button>
      {adding && <AddPcDialog onClose={() => setAdding(false)} />}
    </>
  );
}

/** Öffnet diese Bots im Tailscale-Netz und zeigt den kurzen Code für den anderen PC. */
function ShareCode() {
  const { t } = useT();
  const [shown, setShown] = useState<ShownCode | null>(null);
  const [problem, setProblem] = useState<AgentError | null>(null);
  const [busy, setBusy] = useState(false);

  async function show() {
    setBusy(true);
    setProblem(null);
    try {
      setShown(await api.showPcCode());
    } catch (failure) {
      setProblem(failure as AgentError);
    }
    setBusy(false);
  }

  return (
    <section className="space-y-3">
      <h3 className={settingsHeading}>{t("pcs.devices.share")}</h3>
      <p className="text-sm text-fg-muted">{t("pcs.devices.shareText")}</p>
      {/* Der Code gehört zu den Bots, die gerade zu sehen sind, und nicht zu dem PC, an dem man sitzt. */}
      {usesOtherPc() && <p className="text-sm font-medium">{t("pcs.devices.shareOther", { pc: currentPc().name })}</p>}
      {shown && (
        <div className="rounded-2xl surface p-5">
          <p className="text-3xl font-bold tracking-[0.2em] tabular-nums">{shown.code}</p>
          <p className="mt-1.5 text-sm break-words text-fg-muted">
            {t("pcs.devices.valid", { minutes: shown.minutes, url: shown.url })}
          </p>
        </div>
      )}
      {problem && <ProblemNote problem={problem} />}
      <button
        type="button"
        className={shown ? "btn-secondary" : "btn-primary"}
        disabled={busy}
        onClick={() => void show()}
      >
        {t(busy ? "onboarding.connect.busy" : shown ? "pcs.devices.newCode" : "pcs.devices.showCode")}
      </button>
    </section>
  );
}
