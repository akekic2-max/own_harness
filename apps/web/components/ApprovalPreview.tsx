"use client";

import { useEffect, useState } from "react";
import type { Agent, Approval, ApprovalDecision } from "@/lib/api";
import { actionQuestion, factLine, isHtml } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { ApprovalButtons } from "./ApprovalCard";
import { ApprovalContent } from "./ApprovalContent";
import { EditForm, RespondForm } from "./ApprovalForms";
import { ApprovalMore } from "./ApprovalMore";
import { Avatar } from "./Avatar";
import { CloseIcon } from "./Icons";
import { PaneHeader } from "./SidePane";
import { iconButton } from "./ui";

// So lange sind die Knöpfe einer neuen Anfrage gesperrt.
const GUARD_MS = 700;

/**
 * Zeigt groß, was ein Bot gleich tun will, und nimmt unten die Entscheidung an, rechts neben dem Chat oder auf
 * dem Handy in einem Blatt. Im Chat steht dazu nur ein kurzer Hinweis.
 */
export function ApprovalPreview(props: {
  approval: Approval;
  agent: Agent;
  disabled: boolean;
  onDecide: (decision: ApprovalDecision) => void;
  onClose: () => void;
  /** Warum der Bot fragt, in seinen Worten. Im Chat steht das schon daneben. */
  note?: string;
  /** Führt zum Chat, aus dem die Anfrage kommt. Fehlt, wenn man schon dort ist. */
  onOpenChat?: () => void;
}) {
  const { approval, agent, onDecide, onOpenChat } = props;
  const { t } = useT();
  const [form, setForm] = useState<"edit" | "respond" | null>(null);
  const [exact, setExact] = useState(false);

  // Nach einer Entscheidung erscheint hier sofort die nächste Anfrage, mit dem Knopf an derselben Stelle. Ein
  // Doppelklick würde sonst etwas erlauben, das noch niemand gelesen hat.
  const [guarded, setGuarded] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setGuarded(false), GUARD_MS);
    return () => clearTimeout(timer);
  }, []);
  const disabled = props.disabled || guarded;

  // Eine E-Mail liegt auf weißem Papier. Die Leiste darunter behält die Farben des Designs.
  const onPaper = form !== "edit" && !exact && approval.args.some(isHtml);

  // Solange ein Formular offen ist, gilt nur dieses. Sonst liefe die alte Fassung, obwohl man sie gerade ändert.
  const more = form ? [] : [
    { label: t("chat.approval.respond"), disabled, onClick: () => setForm("respond") },
    // „Immer“ gilt für alle, die den Bot nutzen. Das entscheidet nur, wem er gehört.
    ...(agent.owned
      ? [
          {
            label: t("chat.approval.allowAlways"),
            hint: t("chat.approval.alwaysHint", { name: agent.name }),
            disabled,
            onClick: () => onDecide({ decision: "always" }),
          },
        ]
      : []),
    {
      label: t(exact ? "chat.approval.asDesign" : "chat.approval.asSource"),
      onClick: () => setExact(!exact),
    },
    ...(onOpenChat ? [{ label: t("chat.approvals.openChat"), onClick: onOpenChat }] : []),
  ];

  return (
    <>
      <PaneHeader
        figure={<Avatar agent={agent} size={46} />}
        title={t("chat.approval.preview", { action: approval.action })}
        text={[approval.app, props.note].filter(Boolean).join(": ")}
      >
        {more.length > 0 && <ApprovalMore entries={more} />}
        <button
          type="button"
          onClick={props.onClose}
          aria-label={t("chat.approval.previewClose")}
          title={t("chat.approval.previewClose")}
          className={iconButton}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
      </PaneHeader>
      <section
        aria-label={t("chat.approval.title", { name: agent.name })}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 md:px-11"
      >
        {/* Die Leiste steht am Ende des Blatts und bleibt beim Scrollen unten im Bild. So verdeckt sie nie den
            Schluss, egal wie hoch sie ist. */}
        <div
          className={`flex min-h-full shrink-0 flex-col pt-4.5 pb-[max(0.75rem,var(--bottom-gap,0px))] md:pb-4 sheet ${
            onPaper ? "[--sheet:#fff]" : ""
          }`}
        >
          <div className={`flex flex-1 flex-col pb-5 ${onPaper ? "paper" : ""}`}>
            {form === "edit" ? (
              <EditForm
                approval={approval}
                agentName={agent.name}
                disabled={disabled}
                onSubmit={(args) => onDecide({ decision: "edited", args })}
                onCancel={() => setForm(null)}
              />
            ) : (
              <ApprovalContent approval={approval} exact={exact} />
            )}
          </div>
          {/* Die negativen Ränder gleichen die des Blatts aus (`sheet` in globals.css). */}
          {form !== "edit" && (
            <div className="sticky bottom-[max(0.75rem,var(--bottom-gap,0px))] -mx-4 rounded-3xl bg-bar p-4 pl-5.5 shadow-[0_14px_40px_rgb(0_0_0/0.22)] [--card:var(--bar-button)] [--field:var(--bar-button)] md:bottom-4 md:-mx-13">
              {form === "respond" ? (
                <RespondForm
                  agentName={agent.name}
                  disabled={disabled}
                  onSubmit={(message) => onDecide({ decision: "responded", message })}
                  onCancel={() => setForm(null)}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
                  <div className="min-w-40 flex-1">
                    <p className="text-lg font-semibold break-words">{actionQuestion(approval)}</p>
                    <p className="truncate text-sm text-fg-muted">{factLine(approval)}</p>
                  </div>
                  <ApprovalButtons
                    approval={approval}
                    disabled={disabled}
                    onDecide={onDecide}
                    onForm={setForm}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
