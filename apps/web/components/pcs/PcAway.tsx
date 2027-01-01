"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import { currentPc, isThisPc, listPcs, switchTo } from "@/lib/pcs";
import { AccountMenu } from "../AccountMenu";
import { PcOffIcon } from "../Icons";
import { chatSurface } from "../ui";
import { AddPcDialog } from "./AddPcDialog";
import { PcSection } from "./PcSection";

/**
 * Der gewählte PC antwortet nicht oder nimmt den Zugangscode nicht mehr an. Von hier kommt man zurück zum eigenen
 * PC oder zu einem anderen.
 */
export function PcAway({ locked = false, onRetry }: { locked?: boolean; onRetry?: () => void }) {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  const pc = currentPc();
  const own = listPcs().find(isThisPc);
  return (
    <div className="fixed inset-0 z-50 flex bg-chrome text-fg">
      <div className="flex w-(--sidebar-width) shrink-0 flex-col justify-end px-3 py-3">
        <AccountMenu name={pc.name} subline={t(locked ? "pcs.title" : "pcs.unreachable")} label={t("pcs.title")}>
          <PcSection onAdd={() => setAdding(true)} />
        </AccountMenu>
      </div>
      <main
        className={`mt-(--top-gap) mr-(--frame-gap) mb-(--frame-gap) flex flex-1 flex-col items-center justify-center px-11 pb-15 text-center ${chatSurface}`}
      >
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-field text-fg-muted">
          <PcOffIcon className="h-11 w-11" />
        </span>
        <h1 className="mt-6 text-3xl leading-tight font-bold">
          {t(locked ? "pcs.away.locked" : "pcs.away.title", { name: pc.name })}
        </h1>
        <p role="status" className="mt-2.5 max-w-125 text-base text-fg-muted">
          {t(locked ? "pcs.away.lockedText" : "pcs.away.text")}
        </p>
        <div className="mt-7 flex gap-2.5">
          {locked ? (
            <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
              {t("pcs.add")}
            </button>
          ) : (
            onRetry && (
              <button type="button" className="btn-secondary" onClick={onRetry}>
                {t("pcs.away.retry")}
              </button>
            )
          )}
          {own && (
            <button type="button" className="btn-primary" onClick={() => switchTo(own)}>
              {t("pcs.away.back")}
            </button>
          )}
        </div>
      </main>
      {adding && <AddPcDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
