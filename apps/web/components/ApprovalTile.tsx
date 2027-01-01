"use client";

import type { Approval } from "@/lib/api";
import { actionTitle } from "@/lib/approvals";
import { useT } from "@/lib/i18n";
import { PHONE, useMediaQuery } from "@/lib/useMediaQuery";
import { ChevronIcon, EyeIcon } from "./Icons";

/** Kurzer Platzhalter im Chat für eine Freigabe, deren Inhalt in der Vorschau steht. */
export function ApprovalTile(props: { approval: Approval; open: boolean; onOpen: () => void }) {
  const { t } = useT();
  const phone = useMediaQuery(PHONE);
  const hint = phone ? "approval.previewSheet" : props.open ? "approval.previewOpen" : "approval.previewShow";
  return (
    <button
      type="button"
      onClick={props.onOpen}
      aria-pressed={props.open}
      className="flex w-full max-w-96 items-center gap-3.5 rounded-2xl p-2.5 text-left ring-2 ring-stroke ring-inset hover:bg-hover aria-pressed:ring-fg"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-card">
        <EyeIcon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{actionTitle(props.approval)}</span>
        <span className="block text-sm text-fg-muted">
          {t(`chat.${hint}`)}
        </span>
      </span>
      {phone && <ChevronIcon className="mr-1.5 h-5 w-5 shrink-0 -rotate-90 text-fg-muted" />}
    </button>
  );
}
