"use client";

import { useEffect, useState } from "react";
import type { Agent, Approval, ApprovalDecision } from "@/lib/api";
import { isHtml, previewPage, splitArgs } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { ApprovalButtons, MoreApprovalButtons, OpenOrders } from "./ApprovalCard";
import { EditForm, RespondForm } from "./ApprovalForms";
import { Avatar } from "./Avatar";
import { CloseIcon } from "./Icons";
import { PaneHeader } from "./SidePane";
import { iconButton } from "./ui";

// So lange sind die Knöpfe einer neuen Anfrage gesperrt.
const GUARD_MS = 700;

/**
 * Zeigt groß, was ein Bot gleich tun will, und nimmt unten die Entscheidung an, rechts neben dem Chat oder auf
 * dem Handy in einem Blatt. Im Chat steht dazu nur ein
 * kurzer Hinweis.
 */
export function ApprovalPreview(props: {
  approval: Approval;
  agent: Agent;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
  onClose?: () => void;
}) {
  const { approval, agent, onDecide } = props;
  const { t } = useT();
  const [form, setForm] = useState<"edit" | "respond" | null>(null);
  const title = t("chat.approval.title", { name: agent.name });

  // Nach einer Entscheidung erscheint hier sofort die nächste Anfrage, mit dem Knopf an derselben Stelle. Ein
  // Doppelklick würde sonst etwas erlauben, das noch niemand gelesen hat.
  const [guarded, setGuarded] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setGuarded(false), GUARD_MS);
    return () => clearTimeout(timer);
  }, []);
  const disabled = props.disabled || guarded;
  return (
    <>
      <PaneHeader
        figure={<Avatar agent={agent} size="list" />}
        title={t("chat.approval.preview", { action: approval.action })}
        text={approval.app}
      >
        {props.onClose && (
          <button
            type="button"
            onClick={props.onClose}
            aria-label={t("chat.approval.previewClose")}
            title={t("chat.approval.previewClose")}
            className={iconButton}
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        )}
      </PaneHeader>
      <section aria-label={title} className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 md:px-6 md:pb-4">
          <div className="sheet flex min-h-full shrink-0 flex-col p-4 md:p-6">
            {form === "edit" ? (
              <EditForm
                approval={approval}
                agentName={agent.name}
                disabled={disabled}
                onSubmit={(args) => onDecide({ decision: "edited", args })}
                onCancel={() => setForm(null)}
              />
            ) : (
              <Content approval={approval} />
            )}
          </div>
        </div>
        {form !== "edit" && (
          <div className="mx-3 mb-[max(0.75rem,var(--bottom-gap,0px))] rounded-3xl bg-bar px-4 py-3.5 md:px-5 shadow-pop [--card:var(--bar-button)]">
            {form === "respond" ? (
              <RespondForm
                agentName={agent.name}
                disabled={disabled}
                onSubmit={(message) => onDecide({ decision: "responded", message })}
                onCancel={() => setForm(null)}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <p className="min-w-40 flex-1 leading-tight font-semibold">{title}</p>
                  <ApprovalButtons
                    approval={approval}
                    disabled={disabled}
                    onDecide={onDecide}
                    onForm={setForm}
                  />
                </div>
                <MoreApprovalButtons
                  agentName={agent.name}
                  canAlways={agent.owned}
                  disabled={disabled}
                  onDecide={onDecide}
                  onForm={setForm}
                />
              </>
            )}
          </div>
        )}
      </section>
    </>
  );
}

/** Oben die kurzen Angaben wie Empfänger und Betreff, darunter der eigentliche Inhalt. */
function Content({ approval }: { approval: Approval }) {
  const { t } = useT();
  const { facts, contents } = splitArgs(approval.args);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <OpenOrders approval={approval} />
      {approval.args.length === 0 && (
        <p className="text-fg-muted">{t("chat.approval.noArgs")}</p>
      )}
      {facts.length > 0 && (
        <dl className="grid grid-cols-[fit-content(40%)_1fr] gap-x-5 gap-y-1.5">
          {facts.map((arg) => (
            <div key={arg.name} className="contents">
              <dt className="break-words text-fg-muted">{arg.name}</dt>
              <dd className="min-w-0 font-medium break-words">{arg.value || "–"}</dd>
            </div>
          ))}
        </dl>
      )}
      {contents.map((arg) =>
        isHtml(arg) ? (
          <HtmlContent key={arg.name} name={arg.name} html={arg.value} />
        ) : (
          <div key={arg.name}>
            <h3 className="text-sm text-fg-muted">{arg.name}</h3>
            <p className="mt-1 break-words whitespace-pre-wrap">{arg.value}</p>
          </div>
        ),
      )}
    </div>
  );
}

/**
 * Eine gestaltete E-Mail so, wie sie ankommt. Weil eine Gestaltung auch etwas verstecken kann, lässt sich auf
 * den genauen Inhalt umschalten.
 */
function HtmlContent({ name, html }: { name: string; html: string }) {
  const { t } = useT();
  const [source, setSource] = useState(false);
  return (
    <div className="flex flex-1 flex-col">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-sm text-fg-muted">{name}</h3>
        <div className="flex gap-1">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={source === value}
              onClick={() => setSource(value)}
              className="rounded-full px-3 py-1 text-sm font-medium text-fg-muted hover:text-fg aria-pressed:bg-active aria-pressed:text-fg"
            >
              {t(value ? "chat.approval.asSource" : "chat.approval.asDesign")}
            </button>
          ))}
        </div>
      </div>
      {source ? (
        <pre className="text-sm break-words whitespace-pre-wrap">{html}</pre>
      ) : (
        <>
          <iframe
            title={name}
            sandbox=""
            srcDoc={previewPage(html)}
            className="min-h-96 w-full flex-1 rounded-xl bg-white [color-scheme:light]"
          />
          <p className="mt-2 text-xs text-fg-muted">{t("chat.approval.imagesBlocked")}</p>
        </>
      )}
    </div>
  );
}
