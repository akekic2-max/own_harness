"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { Markdown } from "../Markdown";
import { SectionHead } from "./ListSection";
import { RulesForm } from "./RulesForm";
import { parseRules, rulesBody } from "./rules";
import { EditButton, ErrorCard } from "./shared";
import { useLoaded } from "./useLoaded";

/** The rules every bot follows. Everyone can read them, only the admin changes them. */
export function RulesPage() {
  const { t } = useT();
  const { is_admin: canEdit } = useMe();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const { data, error, retry } = useLoaded(api.knowledgeRules, version);

  if (error) {
    return <ErrorCard onRetry={retry}>{t("knowledge.rules.loadError", { error })}</ErrorCard>;
  }
  if (!data) return <p className="text-sm text-fg-muted">{t("knowledge.shared.loading")}</p>;

  const { content } = data;
  const rules = parseRules(content);
  const empty = !rulesBody(content);

  if (empty && !editing) {
    return (
      <EmptyHint title={t("knowledge.rules.emptyTitle")} text={t("knowledge.rules.empty")}>
        {canEdit && (
          <button type="button" onClick={() => setEditing(true)} className="btn-primary">
            {t("knowledge.rules.first")}
          </button>
        )}
      </EmptyHint>
    );
  }

  return (
    <section>
      <SectionHead
        title={t("knowledge.rules.title")}
        count={rules?.length}
        hint={t("knowledge.rules.description")}
        action={
          canEdit &&
          !editing && (
            <EditButton name={t("knowledge.rules.title")} onClick={() => setEditing(true)} />
          )
        }
      />
      <div className="mt-3">
        {editing ? (
          <RulesForm
            content={content}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setVersion((value) => value + 1);
              setEditing(false);
            }}
          />
        ) : rules ? (
          <ul className="divide-y divide-stroke">
            {rules.map((rule, index) => (
              <li key={index} className="py-3">
                <div className="max-w-[46rem] wrap-anywhere">
                  <Markdown text={rule} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="max-w-[46rem] wrap-anywhere">
            <Markdown text={rulesBody(content)} />
          </div>
        )}
      </div>
    </section>
  );
}
