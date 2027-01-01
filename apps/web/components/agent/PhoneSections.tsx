"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api, type Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { AppsIcon, BellIcon, ChevronIcon, FileIcon } from "../Icons";
import { Switch } from "../Switch";

/**
 * Was am Computer neben dem Chat oder in der Spalte links steht und auf dem Handy dort keinen Platz hat: die
 * Mitteilungen dieses Bots, seine Bibliothek und seine Apps.
 */
export function PhoneSections(props: {
  agent: Agent;
  onOpenLibrary: () => void;
  onOpenTools: () => void;
}) {
  const { agent } = props;
  const { t } = useT();
  return (
    <ul className="space-y-1 md:hidden">
      <NotificationsRow agent={agent} />
      <LinkRow
        icon={<FileIcon />}
        title={t("agent.panel.library")}
        text={t("agent.phone.library")}
        onClick={props.onOpenLibrary}
      />
      {/* Apps verbindet nur, wem der Bot gehört. */}
      {agent.owned && (
        <LinkRow
          icon={<AppsIcon />}
          title={t("agent.general.apps")}
          text={t("agent.phone.apps")}
          onClick={props.onOpenTools}
        />
      )}
    </ul>
  );
}

/** Schaltet die Mitteilungen dieses einen Bots, auf allen Geräten der Person. */
function NotificationsRow({ agent }: { agent: Agent }) {
  const { t } = useT();
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.botNotifies(agent.id).then((answer) => setOn(answer.on), () => setFailed(true));
  }, [agent.id]);

  // Der Schalter reagiert sofort. Kommt die Änderung nicht an, springt er zurück.
  function toggle() {
    const next = !on;
    setOn(next);
    setFailed(false);
    api.setBotNotifies(agent.id, next).catch(() => {
      setOn(!next);
      setFailed(true);
    });
  }

  return (
    <li className="flex min-h-15 items-center gap-3.5">
      <RowText
        icon={<BellIcon />}
        title={t("common.settings.tab.notifications")}
        text={failed ? t("agent.phone.failed") : t("agent.phone.notifications", { name: agent.name })}
      />
      <Switch
        label={t("common.settings.tab.notifications")}
        on={on ?? false}
        disabled={on === null}
        onToggle={toggle}
      />
    </li>
  );
}

/** Zeile, die zu einer eigenen Ansicht führt. */
function LinkRow(props: { icon: ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={props.onClick} className="flex min-h-15 w-full items-center gap-3.5 text-left">
        <RowText {...props} />
        <ChevronIcon className="h-5 w-5 -rotate-90 text-fg-muted" />
      </button>
    </li>
  );
}

/** Symbol, Name und ein kurzer Satz. */
function RowText({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-card [&>svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{title}</span>
        <span className="block truncate text-sm text-fg-muted">{text}</span>
      </span>
    </>
  );
}
