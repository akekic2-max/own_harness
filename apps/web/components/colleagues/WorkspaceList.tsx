"use client";

import { useEffect, type ReactNode } from "react";
import type { TeamWorkspace } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { CheckIcon, PersonAddIcon } from "../Icons";
import { Initial } from "../Initial";

/**
 * Die Workspaces im Unternehmen, ein Abschnitt im Menü am Namen. Die Liste lädt bei jedem Öffnen neu, damit neue
 * Personen gleich dabei sind.
 */
export function WorkspaceList(props: {
  /** „null“, solange die Liste zum ersten Mal lädt. */
  workspaces: TeamWorkspace[] | null;
  error: string | null;
  onRefresh: () => Promise<void>;
  /** Wessen Workspace gerade offen ist. „null“ ist der eigene. */
  currentId: string | null;
  /** Öffnet einen fremden Workspace oder mit „null“ wieder den eigenen. */
  onOpen: (id: string | null) => void;
  onInvite: () => void;
}) {
  const { t } = useT();
  const me = useMe();
  const { workspaces, error, onRefresh } = props;

  useEffect(() => void onRefresh(), [onRefresh]);

  return (
    <section>
      <h2 className="px-2.5 py-2 text-lg font-semibold">{t("common.workspaces.title")}</h2>
      {error && (
        <p role="alert" className="px-2.5 pb-2 text-sm text-danger">
          {error}
        </p>
      )}
      {!workspaces && !error && (
        <p className="px-2.5 pb-2 text-sm text-fg-muted">{t("common.loading")}</p>
      )}
      {workspaces?.map((item) => (
        <Entry
          key={item.id}
          icon={<Initial name={item.name} />}
          title={item.name}
          text={item.own ? t("common.workspaces.own") : <BotCount workspace={item} />}
          current={item.own ? props.currentId === null : item.id === props.currentId}
          onClick={() => props.onOpen(item.own ? null : item.id)}
        />
      ))}
      {me.is_admin && (
        <Entry
          icon={<PersonAddIcon className="mx-2.5 h-5 w-5 shrink-0" />}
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
      className="flex min-h-12.5 w-full items-center gap-3 rounded-2xl py-2 pr-3.5 pl-2.5 text-left hover:bg-hover aria-[current=true]:bg-active"
    >
      {props.icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base leading-snug font-semibold">{props.title}</span>
        {props.text && <span className="block truncate text-sm text-fg-muted">{props.text}</span>}
      </span>
      {props.current && <CheckIcon className="h-5 w-5 shrink-0" />}
    </button>
  );
}
