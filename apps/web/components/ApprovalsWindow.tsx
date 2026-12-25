"use client";

import type { Agent, ApprovalDecision, PendingApproval } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { ApprovalRun } from "@/lib/useApprovals";
import { ApprovalCard } from "./ApprovalCard";
import { Avatar } from "./Avatar";
import { formatGoalRelative } from "./goals/format";
import { StatusLine } from "./goals/StatusLine";
import { OverlayWindow } from "./OverlayWindow";

type Props = {
  agents: Agent[];
  open: PendingApproval[];
  /** Decided since the window was opened; they stay visible with their result. */
  decided: PendingApproval[];
  runs: Record<string, ApprovalRun>;
  loadFailed: boolean;
  onDecide: (item: PendingApproval, decision: ApprovalDecision) => void;
  onOpenChat: (agentId: string, chatId: string) => void;
  onClose: () => void;
};

/** Window with everything the bots are waiting for, opened from the sidebar. */
export function ApprovalsWindow(props: Props) {
  const { t } = useT();
  const chats = groupByChat([...props.decided, ...props.open]);
  return (
    <OverlayWindow label={t("chat.approvals.title")} onClose={props.onClose}>
      <h1 className="mb-6 text-2xl leading-tight font-semibold">{t("chat.approvals.title")}</h1>
      {props.loadFailed && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {t("chat.approvals.loadError")}
        </p>
      )}
      {chats.length === 0 && !props.loadFailed && (
        <div className="space-y-1 text-sm">
          <p className="font-medium">{t("chat.approvals.empty")}</p>
          <p className="text-fg-muted">{t("chat.approvals.emptyHint")}</p>
        </div>
      )}
      <div className="space-y-10">
        {chats.map((items) => (
          <ChatApprovals
            key={items[0].chat_id}
            items={items}
            agent={props.agents.find((agent) => agent.id === items[0].agent_id)}
            run={props.runs[items[0].chat_id]}
            onDecide={props.onDecide}
            onOpenChat={() => props.onOpenChat(items[0].agent_id, items[0].chat_id)}
          />
        ))}
      </div>
    </OverlayWindow>
  );
}

// Ein Bot macht erst weiter, wenn alle Anfragen seines Chats entschieden sind. Deshalb stehen sie
// zusammen.
function ChatApprovals({
  items,
  agent,
  run,
  onDecide,
  onOpenChat,
}: {
  items: PendingApproval[];
  agent: Agent | undefined;
  run: ApprovalRun | undefined;
  onDecide: Props["onDecide"];
  onOpenChat: () => void;
}) {
  const { t, locale } = useT();
  const name = agent?.name ?? "Bot";
  const open = items.filter((item) => item.status === "pending");
  const latest = items[items.length - 1];
  const running = run?.state === "running";
  return (
    <section aria-label={`${name}: ${latest.chat_title}`}>
      <header className="mb-3 flex items-center gap-2.5">
        {agent && <Avatar agent={agent} />}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-fg-muted">
            {latest.chat_title} · {formatGoalRelative(latest.created_at, locale)}
          </p>
        </div>
        <button type="button" onClick={onOpenChat} className="btn-secondary shrink-0">
          {t("chat.approvals.openChat")}
        </button>
      </header>
      {latest.note && (
        <p className="mb-3 line-clamp-4 text-sm break-words whitespace-pre-wrap">{latest.note}</p>
      )}
      <div className="space-y-2.5">
        {items.map((item) => (
          <ApprovalCard
            key={item.id}
            approval={item}
            agentName={name}
            canAlways={agent?.owned ?? false}
            disabled={running}
            onDecide={(decision) => onDecide(item, decision)}
          />
        ))}
      </div>
      <div className="mt-3 text-sm text-fg-muted">
        {running && <StatusLine text={t("chat.approvals.running", { name })} />}
        {run?.state === "failed" && (
          <p role="alert" className="text-danger">
            {t("chat.approvals.failed", { error: run.error })}
          </p>
        )}
        {run?.state === "done" && open.length === 0 && (
          <p role="status">{t("chat.approvals.done", { name })}</p>
        )}
        {!running && open.length > 0 && items.length > 1 && (
          <p>{t("chat.approvals.batch", { name })}</p>
        )}
      </div>
    </section>
  );
}

function groupByChat(items: PendingApproval[]): PendingApproval[][] {
  const groups = new Map<string, PendingApproval[]>();
  for (const item of items) groups.set(item.chat_id, [...(groups.get(item.chat_id) ?? []), item]);
  return [...groups.values()];
}
