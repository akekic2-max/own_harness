"use client";

import { useState } from "react";
import type { Agent, ApprovalDecision, PendingApproval } from "@/lib/api";
import { actionQuestion, factLine, hasPreview } from "@/lib/approvals";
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
import { PageTitle } from "./PageTitle";
import { SidePane, WORK_SIZE } from "./SidePane";

type Props = {
  agents: Agent[];
  open: PendingApproval[];
  /** Decided since the window was opened; they stay visible with their result. */
  decided: PendingApproval[];
  runs: Record<string, ApprovalRun>;
  loadFailed: boolean;
  sideWidth: number;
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
  // Ohne Wahl ist es die erste Anfrage, „null“ heißt: Die Vorschau ist zu.
  const [chosenId, setChosenId] = useState<string | null | undefined>();
  const chats = groupByChat([...props.decided, ...props.open]);
  const previewable = wide ? props.open.filter(hasPreview) : [];
  // Nach einer Entscheidung geht es von selbst mit der nächsten Anfrage weiter.
  const shown =
    chosenId === null ? undefined : (previewable.find((item) => item.id === chosenId) ?? previewable[0]);
  const shownAgent = shown && props.agents.find((agent) => agent.id === shown.agent_id);

  const preview = shown && shownAgent && (
    <SidePane
      label={t("chat.approval.preview", { action: shown.action })}
      size={WORK_SIZE}
      width={props.sideWidth}
      onResize={props.onResizePreview}
    >
      <ApprovalPreview
        key={shown.id}
        approval={shown}
        agent={shownAgent}
        note={shown.note}
        disabled={props.runs[shown.chat_id]?.state === "running"}
        onDecide={(decision) => props.onDecide(shown, decision)}
        onClose={() => setChosenId(null)}
        onOpenChat={() => props.onOpenChat(shown.agent_id, shown.chat_id)}
      />
    </SidePane>
  );

  return (
    <OverlayWindow
      label={t("chat.approvals.title")}
      onClose={props.onClose}
      aside={preview}
      padding="md:px-6"
      main
    >
      <PageTitle title={t("chat.approvals.title")} />
      {props.loadFailed && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {t("chat.approvals.loadError")}
        </p>
      )}
      {chats.length === 0 && !props.loadFailed && (
        <EmptyHint title={t("chat.approvals.empty")} text={t("chat.approvals.emptyHint")} />
      )}
      <div className="space-y-3 md:-mt-1.5 md:space-y-1.5">
        {chats.map((items) => (
          <ChatApprovals
            key={items[0].chat_id}
            items={items}
            agent={props.agents.find((agent) => agent.id === items[0].agent_id)}
            // Fragt ein Bot aus mehreren Chats, sagt erst der Titel, worum es geht.
            withTitle={chats.filter(([first]) => first.agent_id === items[0].agent_id).length > 1}
            run={props.runs[items[0].chat_id]}
            previewIds={previewable.map((item) => item.id)}
            shownId={shown?.id ?? null}
            onShow={setChosenId}
            onDecide={props.onDecide}
            onOpenChat={() => props.onOpenChat(items[0].agent_id, items[0].chat_id)}
          />
        ))}
      </div>
      <p className="mt-auto px-3.5 pt-8 text-fg-muted max-md:hidden">{t("chat.approvals.note")}</p>
    </OverlayWindow>
  );
}

// Ein Bot macht erst weiter, wenn alle Anfragen seines Chats entschieden sind. Deshalb stehen sie
// zusammen.
function ChatApprovals({
  items,
  agent,
  withTitle,
  run,
  previewIds,
  shownId,
  onShow,
  onDecide,
  onOpenChat,
}: {
  items: PendingApproval[];
  agent: Agent | undefined;
  withTitle: boolean;
  run: ApprovalRun | undefined;
  /** Diese Anfragen zeigt die Vorschau. In der Liste steht dann nur, worum es geht. */
  previewIds: string[];
  shownId: string | null;
  onShow: (id: string) => void;
  onDecide: Props["onDecide"];
  onOpenChat: () => void;
}) {
  const { t } = useT();
  const phone = useMediaQuery(PHONE);
  const name = agent?.name ?? "Bot";
  const open = items.filter((item) => item.status === "pending");
  const latest = items[items.length - 1];
  const running = run?.state === "running";
  const inList = (item: PendingApproval) => previewIds.includes(item.id);
  return (
    <section aria-label={`${name}: ${latest.chat_title}`}>
      {!phone && !items.every(inList) && (
        <CardsHeader name={name} agent={agent} latest={latest} onOpenChat={onOpenChat} />
      )}
      <div className="space-y-2 md:space-y-1.5">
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
          ) : inList(item) ? (
            <ApprovalRow
              key={item.id}
              approval={item}
              agent={agent}
              name={withTitle ? `${name}: ${latest.chat_title}` : name}
              current={item.id === shownId}
              onShow={() => onShow(item.id)}
            />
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
      <div className="mt-1.5 px-3.5 text-sm text-fg-muted empty:hidden">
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

/** Eine Anfrage in der Liste: wer fragt, was erlaubt werden soll und die kurzen Angaben dazu. */
function ApprovalRow(props: {
  approval: PendingApproval;
  agent: Agent | undefined;
  name: string;
  current: boolean;
  onShow: () => void;
}) {
  const { approval, agent } = props;
  return (
    <button
      type="button"
      onClick={props.onShow}
      aria-pressed={props.current}
      className="flex w-full items-center gap-4 rounded-xl p-3.5 text-left hover:bg-hover aria-pressed:bg-card"
    >
      {agent && <Avatar agent={agent} size={54} />}
      <span className="min-w-0 flex-1">
        <span className="block text-fg-muted">{props.name}</span>
        <span className="block text-row font-semibold break-words">{actionQuestion(approval)}</span>
        {/* Ohne kurze Angaben sagt der Bot selbst, worum es geht. */}
        <span className="block truncate text-fg-muted">{factLine(approval) || approval.note}</span>
      </span>
    </button>
  );
}

/** Steht über ganzen Karten: der Bot, sein Chat und was er dort zuletzt schrieb. */
function CardsHeader(props: {
  name: string;
  agent: Agent | undefined;
  latest: PendingApproval;
  onOpenChat: () => void;
}) {
  const { t, locale } = useT();
  const { agent, latest } = props;
  return (
    <>
      <header className="mb-3 flex items-center gap-4 px-3.5 pt-3.5">
        {agent && <Avatar agent={agent} size={54} />}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-row font-semibold">{props.name}</h2>
          <p className="truncate text-fg-muted">
            {latest.chat_title}, {formatRelative(latest.created_at, locale)}
          </p>
        </div>
        <button type="button" onClick={props.onOpenChat} className="btn-secondary shrink-0">
          {t("chat.approvals.openChat")}
        </button>
      </header>
      {latest.note && (
        <p className="mb-3 line-clamp-4 px-3.5 break-words whitespace-pre-wrap">{latest.note}</p>
      )}
    </>
  );
}

function groupByChat(items: PendingApproval[]): PendingApproval[][] {
  const groups = new Map<string, PendingApproval[]>();
  for (const item of items) groups.set(item.chat_id, [...(groups.get(item.chat_id) ?? []), item]);
  return [...groups.values()];
}
