"use client";

import { useState } from "react";
import type { Agent, ApprovalDecision, PendingApproval } from "@/lib/api";
import { actionTitle, splitArgs } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { OpenOrders } from "./ApprovalCard";
import { ApprovalPreview } from "./ApprovalPreview";
import { Avatar } from "./Avatar";
import { BottomSheet } from "./BottomSheet";

/**
 * Eine Freigabe in der Liste auf dem Handy: wer was tun will und gleich die Entscheidung. „Ansehen“ holt den
 * ganzen Inhalt von unten herauf.
 */
export function ApprovalRequest(props: {
  approval: PendingApproval;
  agent: Agent;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
  onOpenChat: () => void;
}) {
  const { approval, agent, disabled, onDecide } = props;
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const facts = splitArgs(approval.args).facts.map((arg) => arg.value).filter(Boolean);
  const button = { type: "button", disabled } as const;
  return (
    <section
      aria-label={t("chat.approval.title", { name: agent.name })}
      className="rounded-3xl bg-bar p-3.5 [--card:var(--bar-button)]"
    >
      <button
        type="button"
        onClick={props.onOpenChat}
        aria-label={t("chat.approvals.openChatWith", { name: agent.name })}
        className="flex w-full items-center gap-3 text-left"
      >
        <Avatar agent={agent} size="list" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-fg-muted">{agent.name}</span>
          <span className="line-clamp-2 leading-tight font-semibold break-words">
            {actionTitle(approval)}
          </span>
          {facts.length > 0 && (
            <span className="mt-0.5 block truncate text-sm text-fg-muted">{facts.join(", ")}</span>
          )}
        </span>
      </button>
      {approval.note && <p className="mt-2.5 line-clamp-3 text-sm break-words">{approval.note}</p>}
      <div className="mt-2.5 empty:hidden">
        <OpenOrders approval={approval} />
      </div>
      <div className="mt-3 flex gap-2 *:min-w-0 *:flex-1 *:truncate *:px-2">
        <button type="button" onClick={() => setOpen(true)} className="btn-secondary">
          {t("chat.approval.view")}
        </button>
        <button {...button} onClick={() => onDecide({ decision: "rejected" })} className="btn-secondary">
          {t("chat.approval.reject")}
        </button>
        <button {...button} onClick={() => onDecide({ decision: "approved" })} className="btn-primary">
          {t("chat.approval.allow")}
        </button>
      </div>
      {open && (
        <BottomSheet
          label={t("chat.approval.preview", { action: approval.action })}
          onClose={() => setOpen(false)}
        >
          <ApprovalPreview
            approval={approval}
            agent={agent}
            disabled={disabled}
            onDecide={onDecide}
            onClose={() => setOpen(false)}
          />
        </BottomSheet>
      )}
    </section>
  );
}
