"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { currentPc, isThisPc, listPcs, switchTo } from "@/lib/pcs";
import { PcOffIcon } from "../Icons";
import { chatSurface } from "../ui";
import { AddPcDialog } from "./AddPcDialog";

/** Der gewählte PC antwortet nicht. Die App versucht es von selbst weiter. */
export function PcAway({ onRetry }: { onRetry: () => void }) {
  const { t } = useT();
  return (
    <Notice title={t("pcs.away.title", { name: currentPc().name })} text={t("pcs.away.text")}>
      <button type="button" className="btn-secondary" onClick={onRetry}>
        {t("pcs.away.retry")}
      </button>
    </Notice>
  );
}

/** Der gewählte PC nimmt den Zugangscode nicht mehr an. Mit einem neuen kurzen Code geht es weiter. */
export function PcLocked() {
  const { t } = useT();
  const [adding, setAdding] = useState(false);
  return (
    <Notice title={t("pcs.away.locked", { name: currentPc().name })} text={t("pcs.away.lockedText")}>
      <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
        {t("pcs.add")}
      </button>
      {adding && <AddPcDialog again={currentPc()} onClose={() => setAdding(false)} />}
    </Notice>
  );
}

/** Füllt das Fenster und bietet immer den Weg zurück zum eigenen PC an. Links unten bleibt Platz für das Menü. */
function Notice(props: { title: string; text: string; children: ReactNode }) {
  const { t } = useT();
  const own = listPcs().find(isThisPc);
  return (
    <div className="fixed inset-0 z-50 flex bg-chrome text-fg">
      <div className="hidden w-(--sidebar-width) shrink-0 md:block" />
      <main
        className={`mt-(--top-gap) mb-(--frame-gap) flex flex-1 flex-col items-center justify-center px-6 pb-15 text-center md:mr-(--frame-gap) ${chatSurface}`}
      >
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-field text-fg-muted">
          <PcOffIcon className="h-11 w-11" />
        </span>
        <h1 className="mt-6 text-3xl leading-tight font-bold">{props.title}</h1>
        <p role="status" className="mt-2.5 max-w-125 text-base text-fg-muted">{props.text}</p>
        <div className="mt-7 flex flex-wrap justify-center gap-2.5">
          {props.children}
          {own && (
            <button type="button" className="btn-primary" onClick={() => switchTo(own)}>
              {t("pcs.away.back")}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
