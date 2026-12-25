"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { Markdown } from "../Markdown";
import { Entry } from "./Entry";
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
      <div className="mt-4">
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
          <ol className="stagger space-y-3">
            {rules.map((rule, index) => (
              <li key={index} className="tint-card flex gap-4 rounded-2xl px-5 py-4">
                <span
                  aria-hidden
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-pane text-xs font-semibold text-fg-muted tabular-nums"
                >
                  {index + 1}
                </span>
                <Entry text={rule} />
              </li>
            ))}
          </ol>
        ) : (
          <div className="prose-quiet-code max-w-[46rem] wrap-anywhere">
            <Markdown text={rulesBody(content)} />
          </div>
        )}
      </div>
    </section>
  );
}
