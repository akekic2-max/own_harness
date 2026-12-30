import { useEffect, useState } from "react";
import { api, type Connection } from "@/lib/api";
import { fileUrl } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { PlugIcon } from "../Icons";
import { AppIcon } from "../ToolsView";

/** Die verbundenen Apps des Bots. Ihre Tools stehen ihm in jeder Antwort zur Verfügung. */
export function ConnectedApps({ agentId }: { agentId: string }) {
  const { t, language } = useT();
  const [apps, setApps] = useState<Connection[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setApps(null);
    setError(null);
    api
      .connections(agentId)
      .then((list) => active && setApps(list))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [agentId, language]);

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!apps) return <p className="text-sm text-fg-muted">{t("agent.common.loading")}</p>;
  if (apps.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-fg-muted">
        <PlugIcon className="h-4 w-4 shrink-0" />
        {t("agent.apps.empty")}
      </p>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {apps.map((app) => (
        <li
          key={app.key}
          className="flex items-center gap-2 rounded-full border border-stroke bg-pane py-1 pr-3 pl-1 text-sm font-medium"
        >
          <span className="[&_img]:h-6 [&_img]:w-6 [&_img]:rounded-full [&_img]:p-0.5 [&>span]:h-6 [&>span]:w-6 [&>span]:rounded-full [&>span]:text-xs">
            <AppIcon name={app.name} src={fileUrl(`/api/tools/${app.key}/icon`)} />
          </span>
          {app.name}
          <span
            className="h-1.5 w-1.5 rounded-full bg-success"
            aria-label={t("agent.apps.connected")}
          />
        </li>
      ))}
    </ul>
  );
}
