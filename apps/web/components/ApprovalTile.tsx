"use client";

import type { Approval } from "@/lib/api";
import { isHtml } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { PHONE, useMediaQuery } from "@/lib/useMediaQuery";
import { FileIcon, MailIcon, RightIcon } from "./Icons";

/** Kurzer Platzhalter im Chat für eine Freigabe, deren Inhalt in der Vorschau steht. */
export function ApprovalTile(props: { approval: Approval; open: boolean; onOpen: () => void }) {
  const { t } = useT();
  const phone = useMediaQuery(PHONE);
  const hint = phone ? "approval.previewSheet" : props.open ? "approval.previewOpen" : "approval.previewShow";
  // Eine gestaltete Seite ist fast immer eine E-Mail.
  const Symbol = props.approval.args.some(isHtml) ? MailIcon : FileIcon;
  return (
    <button
      type="button"
      onClick={props.onOpen}
      aria-pressed={props.open}
      className="flex w-full max-w-[min(100%,21.875rem)] items-center gap-3 rounded-2xl py-3 pr-4 pl-3 text-left ring-2 ring-stroke ring-inset hover:bg-hover aria-pressed:ring-fg"
    >
      <span className="flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-lg bg-card">
        <Symbol className="h-5.5 w-5.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-md leading-tight font-semibold">{props.approval.action}</span>
        <span className="block text-sm text-fg-muted">{t(`chat.${hint}`)}</span>
      </span>
      {phone && <RightIcon className="mr-1.5 h-5 w-5 shrink-0 text-fg-muted" />}
    </button>
  );
}
