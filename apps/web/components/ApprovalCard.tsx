"use client";

import { useState } from "react";
import type { Approval, ApprovalDecision } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { ROUTINE_OFFER_TOOL } from "@/lib/routineOffer";
import { EditForm, RespondForm } from "./ApprovalForms";
import { CheckIcon, ChevronIcon } from "./Icons";
import { RoutineOfferCard } from "./RoutineOfferCard";

/** Was nach der Entscheidung auf der zugeklappten Karte steht. */
const RESULT: Record<Exclude<Approval["status"], "pending">, MessageKey> = {
  approved: "chat.approval.approved",
  always: "chat.approval.always",
  edited: "chat.approval.edited",
  rejected: "chat.approval.rejected",
  responded: "chat.approval.responded",
  expired: "chat.approval.expired",
};

/** A paused app action: shows exactly what the bot wants to do and takes the decision. */
export function ApprovalCard({
  approval,
  agentName,
  canAlways,
  disabled,
  onDecide,
}: {
  approval: Approval;
  agentName: string;
  /** "Always" counts for everyone who uses the bot, so only its owner may choose it. */
  canAlways: boolean;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
}) {
  const { t } = useT();
  const [form, setForm] = useState<"edit" | "respond" | null>(null);
  const action = approval.app ? `${approval.app}: ${approval.action}` : approval.action;
  if (approval.tool === ROUTINE_OFFER_TOOL) {
    return (
      <RoutineOfferCard
        approval={approval}
        agentName={agentName}
        disabled={disabled}
        onDecide={onDecide}
      />
    );
  }
  if (approval.status !== "pending") {
    const allowed = ["approved", "always", "edited"].includes(approval.status);
    return (
      <details className="group rounded-xl surface px-4 py-2.5 text-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          {allowed && <CheckIcon className="h-4 w-4 shrink-0 text-success" />}
          <span className="shrink-0 text-fg-muted">{t(RESULT[approval.status])}</span>
          <span className="min-w-0 truncate font-medium">{action}</span>
          <ChevronIcon className="ml-auto h-3.5 w-3.5 shrink-0 text-fg-muted transition-transform group-open:rotate-180" />
        </summary>
        {approval.message && (
          <p className="mt-3 break-words whitespace-pre-wrap">
            <span className="block text-xs font-medium text-fg-muted">
              {t("chat.approval.yourAnswer")}
            </span>
            {approval.message}
          </p>
        )}
        <Details approval={approval} />
      </details>
    );
  }
  return (
    <section
      aria-label={t("chat.approval.title", { name: agentName })}
      className="rounded-2xl surface border-warning/50! p-5"
    >
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
        {t("chat.approval.title", { name: agentName })}
      </p>
      <h3 className="mt-1.5 text-base font-semibold break-words">{action}</h3>
      {approval.warning && (
        <p className="mt-3 text-sm break-words whitespace-pre-wrap">
          <span className="block font-medium text-warning">{t("chat.approval.openOrders")}</span>
          {approval.warning}
        </p>
      )}
      {form === "edit" && (
        <EditForm
          approval={approval}
          agentName={agentName}
          disabled={disabled}
          onSubmit={(args) => onDecide({ decision: "edited", args })}
          onCancel={() => setForm(null)}
        />
      )}
      {form !== "edit" && <Details approval={approval} />}
      {form === "respond" && (
        <RespondForm
          agentName={agentName}
          disabled={disabled}
          onSubmit={(message) => onDecide({ decision: "responded", message })}
          onCancel={() => setForm(null)}
        />
      )}
      {form === null && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDecide({ decision: "approved" })}
              className="btn-primary"
            >
              {t("chat.approval.allow")}
            </button>
            {approval.args.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setForm("edit")}
                className="btn-secondary"
              >
                {t("chat.approval.edit")}
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => onDecide({ decision: "rejected" })}
              className="btn-secondary"
            >
              {t("chat.approval.reject")}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setForm("respond")}
              className="btn-secondary"
            >
              {t("chat.approval.respond")}
            </button>
            {canAlways && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onDecide({ decision: "always" })}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-fg-muted hover:bg-hover hover:text-fg disabled:opacity-50"
              >
                {t("chat.approval.allowAlways")}
              </button>
            )}
          </div>
          {canAlways && (
            <p className="mt-2.5 text-xs text-fg-subtle">
              {t("chat.approval.alwaysHint", { name: agentName })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** Alle Angaben der Aktion, damit man sieht, was genau passieren würde. */
function Details({ approval }: { approval: Approval }) {
  const { t } = useT();
  if (approval.args.length === 0) {
    return <p className="mt-3 text-sm text-fg-muted">{t("chat.approval.noArgs")}</p>;
  }
  return (
    <dl className="mt-3 max-h-80 space-y-2.5 overflow-y-auto rounded-lg bg-card px-3.5 py-3 text-sm">
      {approval.args.map((arg) => (
        <div key={arg.name}>
          <dt className="text-xs font-medium text-fg-muted">{arg.name}</dt>
          <dd className="mt-0.5 break-words whitespace-pre-wrap">{arg.value || "–"}</dd>
        </div>
      ))}
    </dl>
  );
}
