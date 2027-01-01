"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api, type TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { CheckIcon, PersonAddIcon } from "../Icons";
import { Initial } from "./Initial";

/**
 * Die Workspaces im Unternehmen, ein Abschnitt im Menü am Namen. Die Liste lädt bei jedem Öffnen neu, damit neue
 * Personen gleich dabei sind.
 */
export function WorkspaceList(props: {
  /** Wessen Workspace gerade offen ist. „null“ ist der eigene. */
  currentId: string | null;
  /** Öffnet einen fremden Workspace oder mit „null“ wieder den eigenen. */
  onOpen: (workspace: TeamWorkspace | null) => void;
  onInvite: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const [workspaces, setWorkspaces] = useState<TeamWorkspace[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .workspaces()
      .then(setWorkspaces)
      .catch((failure: Error) => setError(failure.message));
  }, []);

  return (
    <section>
      <h2 className="px-3 pt-2 pb-1.5 text-base font-semibold">{t("common.workspaces.title")}</h2>
      {error && (
        <p role="alert" className="px-3 pb-2 text-sm text-danger">
          {error}
        </p>
      )}
      {workspaces.map((item) => (
        <Entry
          key={item.id}
          icon={<Initial name={item.name} />}
          title={item.name}
          text={item.own ? t("common.workspaces.own") : <BotCount workspace={item} />}
          current={item.own ? props.currentId === null : item.id === props.currentId}
          onClick={() => props.onOpen(item.own ? null : item)}
        />
      ))}
      {me.is_admin && (
        <Entry
          icon={<PersonAddIcon className="mx-2.5 h-5 w-5" />}
          title={t("common.workspaces.invite")}
          onClick={props.onInvite}
        />
      )}
    </section>
  );
}

/** „3 Bots, 1 für dich freigegeben“. */
function BotCount({ workspace: { bots } }: { workspace: TeamWorkspace }) {
  const { t } = useT();
  const count = bots.length;
  const all = t(count === 1 ? "common.workspaces.bots.one" : "common.workspaces.bots.other", { count });
  const usable = bots.filter((bot) => bot.usable).length;
  return usable ? t("common.workspaces.usable", { bots: all, count: usable }) : all;
}

/** Eine Zeile im Menü. */
function Entry(props: {
  icon: ReactNode;
  title: string;
  text?: ReactNode;
  current?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-current={props.current || undefined}
      className="flex min-h-13 w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left hover:bg-hover aria-[current=true]:bg-active"
    >
      {props.icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base leading-tight font-medium">{props.title}</span>
        {props.text && <span className="block truncate text-sm text-fg-muted">{props.text}</span>}
      </span>
      {props.current && <CheckIcon className="h-5 w-5 shrink-0" />}
    </button>
  );
}
