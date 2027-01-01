import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** Die Namen der verbundenen Apps in einem Satz, zum Beispiel „Mailchimp und Notion“. */
export function useConnectedApps(agentId: string): string {
  const { t, locale } = useT();
  const [text, setText] = useState("");
  useEffect(() => {
    let active = true;
    api.connections(agentId).then(
      (apps) => {
        if (!active) return;
        const names = apps.map((app) => app.name);
        setText(new Intl.ListFormat(locale).format(names) || t("agent.apps.empty"));
      },
      (failure: Error) => active && setText(failure.message),
    );
    return () => {
      active = false;
    };
  }, [agentId, locale, t]);
  return text;
}
