"use client";

import { useState } from "react";
import { isOpenedRemotely } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { currentPc } from "@/lib/pcs";
import type { useColleagues } from "@/lib/useColleagues";
import { AccountMenu } from "./AccountMenu";
import { WorkspaceList } from "./colleagues/WorkspaceList";
import { SettingsIcon } from "./Icons";
import { AddPcDialog } from "./pcs/AddPcDialog";
import { PcSection } from "./pcs/PcSection";

/**
 * Der Fuß der linken Spalte: links das Menü am Namen, rechts die Einstellungen. Er ist im eigenen und in einem
 * fremden Workspace derselbe. Auf dem Handy fehlt er, dort gibt es die Leiste unten.
 */
export function SidebarFooter(props: {
  colleagues: ReturnType<typeof useColleagues>;
  /** Öffnet einen fremden Workspace oder mit „null“ wieder den eigenen. */
  onVisit: (id: string | null) => void;
  onInvite: () => void;
  onOpenSettings: () => void;
  /** Ob gerade die Einstellungen offen sind. */
  inSettings: boolean;
}) {
  const { t } = useT();
  const me = useMe();
  const [addingPc, setAddingPc] = useState(false);
  // Im Team steht hier der Server mit den Workspaces. Wer allein arbeitet, sieht den Namen des Geräts mit den Bots.
  const onlyServer = isOpenedRemotely() && me.team;
  const pc = onlyServer ? t("common.workspaces.server") : currentPc().name || t("pcs.this");
  const { visited } = props.colleagues;
  // In einem fremden Workspace zählt zuerst, wer man selbst ist.
  const name = visited?.name ?? me.name;
  const subline = visited ? t("common.workspaces.you", { name: me.name }) : pc;
  const label = me.team
    ? t("common.workspaces.menu", { name, text: subline })
    : t("pcs.menu", { name, pc });
  return (
    <footer
      className={`mb-2 hidden h-12 items-center justify-between gap-1 rounded-full pr-1 md:flex ${
        props.inSettings ? "bg-picked-area" : ""
      }`}
    >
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
        aria-current={props.inSettings ? "page" : undefined}
        className="flex h-8.5 shrink-0 items-center gap-2 rounded-full px-2 text-base font-medium hover:bg-hover"
      >
        <SettingsIcon className="h-5 w-5" />
        {/* In schmalen Fenstern bliebe sonst kein Platz für den Namen und den PC, im fremden Workspace keiner dafür,
            wer man selbst ist. */}
        {!visited && <span className="hidden lg:inline">{t("common.settings.title")}</span>}
      </button>
      {addingPc && <AddPcDialog onClose={() => setAddingPc(false)} />}
    </footer>
  );
}
