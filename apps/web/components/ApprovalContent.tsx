"use client";

import type { Approval } from "@/lib/api";
import { hasRemoteImages, isHtml, listEntries, previewPage, splitArgs } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { OpenOrders } from "./ApprovalCard";

type Arg = Approval["args"][number];

/**
 * Das Blatt in der Vorschau: oben die kurzen Angaben wie Empfänger und Betreff, darunter der eigentliche Inhalt.
 * `exact` zeigt alles ohne Gestaltung, denn eine Gestaltung kann auch etwas verstecken.
 */
export function ApprovalContent({ approval, exact }: { approval: Approval; exact: boolean }) {
  const { t } = useT();
  const { facts, contents } = splitArgs(approval.args);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <OpenOrders approval={approval} />
      {approval.args.length === 0 && <p className="text-fg-muted">{t("chat.approval.noArgs")}</p>}
      {facts.length > 0 && (
        <dl className="grid grid-cols-[fit-content(40%)_1fr] gap-y-0.5">
          {facts.map((arg) => (
            <div key={arg.name} className="contents">
              <dt className="min-w-18 pr-4 break-words text-fg-muted">{arg.name}</dt>
              <dd className="min-w-0 font-medium break-words">{arg.value || "–"}</dd>
            </div>
          ))}
        </dl>
      )}
      {contents.map((arg) => (
        <Content key={arg.name} arg={arg} exact={exact} />
      ))}
    </div>
  );
}

/** Ein Inhalt, je nach Art als gestaltete Seite, als Liste oder als Text. */
function Content({ arg, exact }: { arg: Arg; exact: boolean }) {
  const entries = listEntries(arg);
  if (!exact && isHtml(arg)) return <HtmlContent name={arg.name} html={arg.value} />;
  if (!exact && entries) return <ListContent entries={entries} />;
  return (
    <div>
      <h3 className="text-sm text-fg-muted">{arg.name}</h3>
      <p className="mt-1 text-md break-words whitespace-pre-wrap">{arg.value}</p>
    </div>
  );
}

/** Mehrere gleichartige Einträge, etwa Texte für den Shop: fett der Titel, darunter der Rest. */
function ListContent({ entries }: { entries: string[][] }) {
  return (
    <ul className="-mt-2.5">
      {entries.map(([title, ...lines], index) => (
        <li key={index} className="py-3.25 break-words">
          <p className="text-md leading-[1.3] font-semibold">{title}</p>
          {lines.map((line, position) => (
            <p key={position} className="text-sm leading-[1.35] text-fg-muted">
              {line}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** Eine gestaltete E-Mail so, wie sie ankommt, über die ganze Breite des Blatts. */
function HtmlContent({ name, html }: { name: string; html: string }) {
  const { t } = useT();
  return (
    <div className="-mx-4 flex flex-1 flex-col md:-mx-6">
      {hasRemoteImages(html) && (
        <p className="px-4 pb-2 text-sm text-fg-muted md:px-6">{t("chat.approval.imagesBlocked")}</p>
      )}
      <iframe
        title={name}
        sandbox=""
        srcDoc={previewPage(html)}
        className="min-h-96 w-full flex-1 bg-white [color-scheme:light]"
      />
    </div>
  );
}
