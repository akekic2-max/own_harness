"use client";

import { useState } from "react";
import type { Approval, ApprovalDecision } from "@/lib/api";
import { actionTitle } from "@/lib/approvals";
import { useT, type MessageKey } from "@/lib/i18n";
import { ROUTINE_OFFER_TOOL } from "@/lib/routineOffer";
import { EditForm, RespondForm } from "./ApprovalForms";
import { DecidedCard } from "./DecidedCard";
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
  const action = actionTitle(approval);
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
      <DecidedCard
        result={t(RESULT[approval.status])}
        title={action}
        allowed={allowed}
        message={approval.message}
      >
        <Details approval={approval} />
      </DecidedCard>
    );
  }
  return (
    <section
      aria-label={t("chat.approval.title", { name: agentName })}
      className="rounded-3xl surface p-5"
    >
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden />
        {t("chat.approval.title", { name: agentName })}
      </p>
      <h3 className="mt-1.5 text-base font-semibold break-words">{action}</h3>
      <div className="mt-3 empty:hidden">
        <OpenOrders approval={approval} />
      </div>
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
        <div className="mt-4">
          <ApprovalButtons
            approval={approval}
            disabled={disabled}
            onDecide={onDecide}
            onForm={setForm}
          />
          <MoreApprovalButtons
            agentName={agentName}
            canAlways={canAlways}
            disabled={disabled}
            onDecide={onDecide}
            onForm={setForm}
          />
        </div>
      )}
    </section>
  );
}

/** Hinweis auf bezahlte Bestellungen, die noch offen sind. */
export function OpenOrders({ approval }: { approval: Approval }) {
  const { t } = useT();
  if (!approval.warning) return null;
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      <span className="block font-semibold text-warning">{t("chat.approval.openOrders")}</span>
      {approval.warning}
    </p>
  );
}

type ButtonProps = {
  approval: Approval;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
  onForm: (form: "edit" | "respond") => void;
};

/** Die Entscheidung. „Erlauben“ steht ganz rechts. */
export function ApprovalButtons({ approval, disabled, onDecide, onForm }: ButtonProps) {
  const { t } = useT();
  const secondary = "btn-secondary btn-large";
  const primary = "btn-primary btn-large";
  const button = { type: "button", disabled } as const;
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:*:flex-1">
      {approval.args.length > 0 && (
        <button {...button} onClick={() => onForm("edit")} className={secondary}>
          {t("chat.approval.edit")}
        </button>
      )}
      <button {...button} onClick={() => onDecide({ decision: "rejected" })} className={secondary}>
        {t("chat.approval.reject")}
      </button>
      <button {...button} onClick={() => onDecide({ decision: "approved" })} className={primary}>
        {t("chat.approval.allow")}
      </button>
    </div>
  );
}

/** Was seltener gebraucht wird, leise darunter: dem Bot antworten oder die Aktion für immer erlauben. */
export function MoreApprovalButtons({
  agentName,
  canAlways,
  disabled,
  onDecide,
  onForm,
}: Omit<ButtonProps, "approval"> & { agentName: string; canAlways: boolean }) {
  const { t } = useT();
  const button = { type: "button", disabled } as const;
  return (
    <div className="mt-1.5 flex flex-wrap items-center">
      <button {...button} onClick={() => onForm("respond")} className="btn-quiet -ml-4.5">
        {t("chat.approval.respond")}
      </button>
      {canAlways && (
        <>
          <button {...button} onClick={() => onDecide({ decision: "always" })} className="btn-quiet">
            {t("chat.approval.allowAlways")}
          </button>
          <p className="min-w-0 grow basis-60 text-xs text-fg-muted">
            {t("chat.approval.alwaysHint", { name: agentName })}
          </p>
        </>
      )}
    </div>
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
