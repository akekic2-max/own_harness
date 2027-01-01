"use client";

import { useState } from "react";
import type { Agent, ApprovalDecision, PendingApproval } from "@/lib/api";
import { actionTitle, hasPreview } from "@/lib/approvals";
import { formatRelative } from "@/lib/dates";
import { useT } from "@/lib/i18n";
import type { ApprovalRun } from "@/lib/useApprovals";
import { PHONE, useMediaQuery, WIDE_SCREEN } from "@/lib/useMediaQuery";
import { ApprovalCard } from "./ApprovalCard";
import { ApprovalPreview } from "./ApprovalPreview";
import { ApprovalRequest } from "./ApprovalRequest";
import { Avatar } from "./Avatar";
import { EmptyHint } from "./EmptyHint";
import { StatusLine } from "./goals/StatusLine";
import { OverlayWindow } from "./OverlayWindow";
import { PREVIEW_SIZE, SidePane } from "./SidePane";

type Props = {
  agents: Agent[];
  open: PendingApproval[];
  /** Decided since the window was opened; they stay visible with their result. */
  decided: PendingApproval[];
  runs: Record<string, ApprovalRun>;
  loadFailed: boolean;
  previewWidth: number;
  onResizePreview: (width: number) => void;
  onDecide: (item: PendingApproval, decision: ApprovalDecision) => void;
  onOpenChat: (agentId: string, chatId: string) => void;
  onClose: () => void;
};

/**
 * Alles, worauf die Bots warten. In breiten Fenstern steht links die Liste und rechts groß, was man gerade
 * erlaubt. Auf dem Handy ist jede Anfrage eine Karte, die man gleich dort entscheidet.
 */
export function ApprovalsWindow(props: Props) {
  const { t } = useT();
  const wide = useMediaQuery(WIDE_SCREEN);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chats = groupByChat([...props.decided, ...props.open]);
  const previewable = wide ? props.open.filter(hasPreview) : [];
  // Nach einer Entscheidung geht es von selbst mit der nächsten Anfrage weiter.
  const shown = previewable.find((item) => item.id === chosenId) ?? previewable[0];
  const shownAgent = shown && props.agents.find((agent) => agent.id === shown.agent_id);

  const preview = shown && shownAgent && (
    <SidePane
      label={t("chat.approval.preview", { action: shown.action })}
      size={PREVIEW_SIZE}
      width={props.previewWidth}
      onResize={props.onResizePreview}
    >
      <ApprovalPreview
        key={shown.id}
        approval={shown}
        agent={shownAgent}
        disabled={props.runs[shown.chat_id]?.state === "running"}
        onDecide={(decision) => props.onDecide(shown, decision)}
      />
    </SidePane>
  );

  return (
    <OverlayWindow label={t("chat.approvals.title")} onClose={props.onClose} aside={preview} main>
      <h1 className="mb-4 text-3xl leading-tight font-bold">{t("chat.approvals.title")}</h1>
      {props.loadFailed && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {t("chat.approvals.loadError")}
        </p>
      )}
      {chats.length === 0 && !props.loadFailed && (
        <EmptyHint title={t("chat.approvals.empty")} text={t("chat.approvals.emptyHint")} />
      )}
      <div className="space-y-3 md:space-y-9">
        {chats.map((items) => (
          <ChatApprovals
            key={items[0].chat_id}
            items={items}
            agent={props.agents.find((agent) => agent.id === items[0].agent_id)}
            run={props.runs[items[0].chat_id]}
            previewIds={previewable.map((item) => item.id)}
            shownId={shown?.id ?? null}
            onShow={setChosenId}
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
  previewIds,
  shownId,
  onShow,
  onDecide,
  onOpenChat,
}: {
  items: PendingApproval[];
  agent: Agent | undefined;
  run: ApprovalRun | undefined;
  /** Diese Anfragen zeigt die Vorschau. In der Liste steht dann nur ihr Name. */
  previewIds: string[];
  shownId: string | null;
  onShow: (id: string) => void;
  onDecide: Props["onDecide"];
  onOpenChat: () => void;
}) {
  const { t, locale } = useT();
  const phone = useMediaQuery(PHONE);
  const name = agent?.name ?? "Bot";
  const open = items.filter((item) => item.status === "pending");
  const latest = items[items.length - 1];
  const running = run?.state === "running";
  return (
    <section aria-label={`${name}: ${latest.chat_title}`}>
      <header className="mb-3 hidden items-center gap-3 md:flex">
        {agent && <Avatar agent={agent} size="list" />}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base leading-tight font-semibold">{name}</h2>
          <p className="truncate text-sm text-fg-muted">
            {latest.chat_title} · {formatRelative(latest.created_at, locale)}
          </p>
        </div>
        <button type="button" onClick={onOpenChat} className="btn-secondary shrink-0">
          {t("chat.approvals.openChat")}
        </button>
      </header>
      {latest.note && (
        <p className="mb-3 line-clamp-4 text-sm max-md:hidden break-words whitespace-pre-wrap">{latest.note}</p>
      )}
      <div className="space-y-2">
        {items.map((item) =>
          phone && agent && hasPreview(item) ? (
            <ApprovalRequest
              key={item.id}
              approval={item}
              agent={agent}
              disabled={running}
              onDecide={(decision) => onDecide(item, decision)}
              onOpenChat={onOpenChat}
            />
          ) : previewIds.includes(item.id) ? (
            <button
              key={item.id}
              type="button"
              onClick={() => onShow(item.id)}
              aria-pressed={item.id === shownId}
              className="block w-full truncate rounded-xl bg-card px-4.5 py-3.5 text-left font-semibold hover:bg-active aria-pressed:bg-picked-area"
            >
              {actionTitle(item)}
            </button>
          ) : (
            <ApprovalCard
              key={item.id}
              approval={item}
              agentName={name}
              canAlways={agent?.owned ?? false}
              disabled={running}
              onDecide={(decision) => onDecide(item, decision)}
            />
          ),
        )}
      </div>
      <div className="mt-3 px-1 text-sm text-fg-muted empty:hidden">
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
