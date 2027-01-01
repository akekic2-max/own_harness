"use client";

import { useState } from "react";
import { isAppWindow, isOpenedRemotely } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { currentPc } from "@/lib/pcs";
import type { useColleagues } from "@/lib/useColleagues";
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
  colleagues: ReturnType<typeof useColleagues>;
  /** Öffnet einen fremden Workspace oder mit „null“ wieder den eigenen. */
  onVisit: (id: string | null) => void;
  onInvite: () => void;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const [addingPc, setAddingPc] = useState(false);
  // Ist nur die App installiert, gibt es auf diesem Gerät keine eigenen Bots und nichts umzuschalten.
  const onlyServer = isOpenedRemotely() && (me.team || isAppWindow());
  const pc = onlyServer ? t("common.workspaces.server") : currentPc().name || t("pcs.this");
  const { visited } = props.colleagues;
  // In einem fremden Workspace zählt zuerst, wer man selbst ist.
  const name = visited?.name ?? me.name;
  const subline = visited ? t("common.workspaces.you", { name: me.name }) : pc;
  const label = me.team
    ? t("common.workspaces.menu", { name, text: subline })
    : t("pcs.menu", { name, pc });
  return (
    <footer className="hidden items-center justify-between gap-2 py-3 md:flex">
      <AccountMenu name={name} subline={subline} label={label}>
        {!onlyServer && <PcSection onAdd={() => setAddingPc(true)} />}
        {me.team && (
          <WorkspaceList
            workspaces={props.colleagues.workspaces}
            error={props.colleagues.error}
            onRefresh={props.colleagues.refresh}
            currentId={visited?.id ?? null}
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
