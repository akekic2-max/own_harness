"use client";

import { useState } from "react";
import type { Approval, ApprovalDecision } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { offeredRoutine } from "@/lib/routineOffer";
import { RespondForm } from "./ApprovalForms";
import { DecidedCard } from "./DecidedCard";

/** Was nach der Entscheidung auf der zugeklappten Karte steht. */
function resultKey(status: Approval["status"]): MessageKey {
  if (status === "approved") return "chat.offer.accepted";
  return status === "responded" ? "chat.approval.responded" : "chat.offer.declined";
}

/**
 * Der Bot bietet an, etwas jeden Tag zu erledigen. Die Karte kommt ohne das Wort „Routine“ aus: Man
 * sieht, was man wann bekommt, und sagt Ja oder Nein.
 */
export function RoutineOfferCard({
  approval,
  agentName,
  disabled,
  onDecide,
}: {
  approval: Approval;
  agentName: string;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  const { t, locale } = useT();
  const [changing, setChanging] = useState(false);
  const offer = offeredRoutine(approval);
  const times = new Intl.ListFormat(locale, { type: "conjunction" }).format(offer.times);
  const when = t("chat.offer.when", { times });
  if (approval.status !== "pending") {
    return (
      <DecidedCard
        result={t(resultKey(approval.status))}
        title={offer.name}
        allowed={approval.status === "approved"}
        message={approval.message}
      >
        <p className="mt-3 font-medium">{when}</p>
        <p className="mt-1 break-words">{offer.description}</p>
      </DecidedCard>
    );
  }
  return (
    <section aria-label={t("chat.offer.title", { name: agentName })} className="rounded-2xl surface p-5">
      <p className="text-sm text-fg-muted">{t("chat.offer.title", { name: agentName })}</p>
      <h3 className="mt-1.5 text-base font-semibold break-words">{offer.name}</h3>
      <p className="mt-2 text-sm font-medium">{when}</p>
      <p className="mt-1 text-sm break-words">{offer.description}</p>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-fg-muted hover:text-fg">
          {t("chat.offer.task", { name: agentName })}
        </summary>
        <p className="mt-2 max-h-60 overflow-y-auto rounded-lg bg-card px-3.5 py-3 break-words whitespace-pre-wrap">
          {offer.task}
        </p>
      </details>
      {changing ? (
        <RespondForm
          agentName={agentName}
          hint={t("chat.offer.changeHint", { name: agentName })}
          disabled={disabled}
          onSubmit={(message) => onDecide({ decision: "responded", message })}
          onCancel={() => setChanging(false)}
        />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDecide({ decision: "approved" })}
              className="btn-primary"
            >
              {t("chat.offer.yes")}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDecide({ decision: "rejected" })}
              className="btn-secondary"
            >
              {t("chat.offer.no")}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setChanging(true)}
              className="btn-secondary"
            >
              {t("chat.offer.change")}
            </button>
          </div>
          <p className="mt-2.5 text-xs text-fg-subtle">{t("chat.offer.hint")}</p>
        </>
      )}
    </section>
  );
}
