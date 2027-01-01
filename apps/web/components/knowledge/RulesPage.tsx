"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { EmptyHint } from "../EmptyHint";
import { PlusIcon } from "../Icons";
import { Markdown } from "../Markdown";
import { RuleForm } from "./RuleForm";
import { RuleList } from "./RuleList";
import { RulesForm } from "./RulesForm";
import { parseRules, rulesBody, rulesToBody, withBody } from "./rules";
import { ErrorCard, type PageHead } from "./shared";
import { useLoaded } from "./useLoaded";

/** Was gerade geschrieben wird: alles als Text, eine neue Regel oder die Regel in dieser Zeile. */
type Editing = "text" | "new" | number | null;

/** The rules every bot follows. Everyone can read them, only the admin changes them. */
export function RulesPage({ head }: { head: PageHead }) {
  const { t } = useT();
  const { is_admin: canEdit } = useMe();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<Editing>(null);
  const { data, error, retry } = useLoaded(api.knowledgeRules, version);

  if (error || !data) {
    return (
      <>
        {head()}
        {error ? (
          <ErrorCard onRetry={retry}>{t("knowledge.rules.loadError", { error })}</ErrorCard>
        ) : (
          <p className="text-fg-muted">{t("knowledge.shared.loading")}</p>
        )}
      </>
    );
  }

  const { content } = data;
  const body = rulesBody(content);
  // Ohne Liste, etwa bei eigenen Überschriften, lässt sich nur der ganze Text bearbeiten.
  const rules = parseRules(content);
  const close = () => setEditing(null);
  async function save(text: string) {
    await api.saveKnowledgeRules(withBody(content, text));
    setVersion((value) => value + 1);
    close();
  }
  const saveRules = (next: string[]) => save(rulesToBody(next));

  if (!body && editing === null) {
    return (
      <>
        {head()}
        <EmptyHint title={t("knowledge.rules.emptyTitle")} text={t("knowledge.rules.empty")}>
          {canEdit && (
            <button type="button" onClick={() => setEditing("new")} className="btn-primary">
              {t("knowledge.rules.first")}
            </button>
          )}
        </EmptyHint>
      </>
    );
  }

  const actions = canEdit && editing !== "text" && (
    <>
      <button type="button" onClick={() => setEditing("text")} className="btn-secondary btn-large">
        {t("knowledge.rules.asText")}
      </button>
      {rules && (
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="btn-primary btn-large inline-flex items-center gap-1.5"
        >
          <PlusIcon className="h-4.5 w-4.5" />
          {t("knowledge.rules.new")}
        </button>
      )}
    </>
  );
  return (
    <>
      {head(actions)}
      <p className="mb-2.5 text-row leading-[1.4] text-fg-muted">{t("knowledge.rules.description")}</p>
      {editing === "text" && <RulesForm initial={body} onSave={save} onClose={close} />}
      {editing === "new" && (
        <div className="py-2.5">
          <RuleForm initial="" onSave={(rule) => saveRules([...(rules ?? []), rule])} onClose={close} />
        </div>
      )}
      {editing !== "text" && rules && (
        <RuleList
          rules={rules}
          edit={
            canEdit
              ? {
                  label: t("knowledge.shared.edit"),
                  onEdit: setEditing,
                  open: typeof editing === "number" ? editing : null,
                  form: typeof editing === "number" && (
                    <RuleForm
                      initial={rules[editing]}
                      onSave={(rule) => saveRules(rules.map((old, at) => (at === editing ? rule : old)))}
                      onDelete={() => saveRules(rules.filter((_, at) => at !== editing))}
                      onClose={close}
                    />
                  ),
                }
              : undefined
          }
        />
      )}
      {editing !== "text" && !rules && (
        <div className="prose-quiet-code max-w-[46rem] wrap-anywhere">
          <Markdown text={body} />
        </div>
      )}
    </>
  );
}
