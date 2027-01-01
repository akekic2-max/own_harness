"use client";

import { useState } from "react";
import type { TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { currentPc } from "@/lib/pcs";
import { AccountMenu } from "./AccountMenu";
import { WorkspaceList } from "./colleagues/WorkspaceList";
import { SettingsIcon } from "./Icons";
import { AddPcDialog } from "./pcs/AddPcDialog";
import { PcSection } from "./pcs/PcSection";
import { iconButton } from "./ui";

/**
 * Der Fuß der linken Spalte: links das Menü am Namen, rechts die Einstellungen. Er ist im eigenen und in einem
 * fremden Workspace derselbe. Die Einstellungen sind nur ein Symbol, damit Name und PC Platz haben. Auf dem
 * Handy fehlt er, dort gibt es die Leiste unten.
 */
export function SidebarFooter(props: {
  /** Der fremde Workspace, den man gerade ansieht. „null“ ist der eigene. */
  visited: TeamWorkspace | null;
  onVisit: (workspace: TeamWorkspace | null) => void;
  onInvite: () => void;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const [addingPc, setAddingPc] = useState(false);
  const pc = currentPc().name || t("pcs.this");
  // In einem fremden Workspace zählt zuerst, wer man selbst ist.
  const name = props.visited?.name ?? me.name;
  const subline = props.visited ? t("common.workspaces.you", { name: me.name }) : pc;
  const label = me.team
    ? t("common.workspaces.menu", { name, text: subline })
    : t("pcs.menu", { name, pc });
  return (
    <footer className="hidden items-center justify-between gap-2 py-3 md:flex">
      <AccountMenu name={name} subline={subline} label={label}>
        <PcSection onAdd={() => setAddingPc(true)} />
        {me.team && (
          <WorkspaceList
            currentId={props.visited?.id ?? null}
            onOpen={props.onVisit}
            onInvite={props.onInvite}
          />
        )}
      </AccountMenu>
      <button
        type="button"
        onClick={props.onOpenSettings}
        aria-label={t("common.settings.title")}
        title={t("common.settings.title")}
        className={iconButton}
      >
        <SettingsIcon className="h-5 w-5" />
      </button>
      {addingPc && <AddPcDialog onClose={() => setAddingPc(false)} />}
    </footer>
  );
}
