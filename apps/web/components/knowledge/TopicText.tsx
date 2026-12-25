"use client";

import { useCallback } from "react";
import { api, type FachwissenEntry } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Markdown } from "../Markdown";
import { Entry } from "./Entry";
import { parseList } from "./rules";
import { useLoaded } from "./useLoaded";

/** Der Text eines Themas. Er wird erst beim Öffnen geladen. */
export function TopicText({ topic }: { topic: FachwissenEntry }) {
  const { t } = useT();
  const { path, updated_at } = topic;
  const load = useCallback(
    () => api.fachwissenFile(path.replace(/^.*\//, "").replace(/\.md$/, "")),
    [path],
  );
  const { data, error } = useLoaded(load, updated_at);
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>;

  // Der Titel steht schon in der Zeile darüber.
  const text = data.content.replace(/^\s*# .*\n?/, "").trim();
  if (!text) return <p className="text-sm text-fg-muted">{t("knowledge.fachwissen.emptyPage")}</p>;
  const facts = parseList(text);
  if (!facts) return <Markdown text={text} />;
  return (
    <ul className="space-y-4">
      {facts.map((fact, index) => (
        <li key={index} className="border-l-2 border-stroke pl-4">
          <Entry text={fact} />
        </li>
      ))}
    </ul>
  );
}
