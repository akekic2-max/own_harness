"use client";

import { useState } from "react";
import { api, type Agent, type Flag, type FlagKind } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { Avatar } from "../Avatar";
import { formatGoalRelative } from "../goals/format";
import { LearnedRow, LearnedSection, quietButton } from "./LearnedList";
import { useLoaded } from "./useLoaded";

/** Die Schlüssel sind die Werte aus der Datenbank und deshalb Deutsch. */
const KINDS: Record<FlagKind, { label: MessageKey; color: string }> = {
  fehlt: { label: "knowledge.flags.kind.missing", color: "text-warning" },
  falsch: { label: "knowledge.flags.kind.wrong", color: "text-danger" },
  widerspruch: { label: "knowledge.flags.kind.contradiction", color: "text-danger" },
};

const loadOpen = () => api.knowledgeFlags("offen");
const loadClosed = async () => {
  const lists = await Promise.all([api.knowledgeFlags("erledigt"), api.knowledgeFlags("verworfen")]);
  return lists.flat().sort((a, b) => when(b).localeCompare(when(a)));
};
const when = (flag: Flag) => flag.resolved_at ?? flag.created_at;

type Props = { agents: Agent[]; version: number; onChanged: () => void };

/** What bots found missing or wrong. Closed reports only appear when someone asks for them. */
export function FlagsSection(props: Props) {
  const { t } = useT();
  const [showClosed, setShowClosed] = useState(false);
  const open = useLoaded(loadOpen, props.version);
  return (
    <>
      <LearnedSection
        title={t("knowledge.learned.flags")}
        hint={open.data?.length ? t("knowledge.flags.hint") : undefined}
        items={open.data}
        error={open.error && t("knowledge.flags.loadError", { error: open.error })}
        onRetry={open.retry}
        empty={t("knowledge.flags.empty.open")}
        footer={
          !showClosed && (
            <button type="button" onClick={() => setShowClosed(true)} className={quietButton}>
              {t("knowledge.flags.showClosed")}
            </button>
          )
        }
      >
        {(flag) => <FlagRow key={flag.id} flag={flag} {...props} />}
      </LearnedSection>
      {showClosed && <ClosedFlags {...props} />}
    </>
  );
}

/** Erledigte und verworfene Meldungen in einer Liste, die neueste zuerst. */
function ClosedFlags(props: Props) {
  const { t } = useT();
  const closed = useLoaded(loadClosed, props.version);
  return (
    <LearnedSection
      title={t("knowledge.flags.closed")}
      items={closed.data}
      error={closed.error && t("knowledge.flags.loadError", { error: closed.error })}
      onRetry={closed.retry}
      empty={t("knowledge.flags.empty.closed")}
    >
      {(flag) => <FlagRow key={flag.id} flag={flag} {...props} />}
    </LearnedSection>
  );
}

/** Eine Meldung. Aufgeklappt stehen Beschreibung, Vorschlag und Quelle da. */
function FlagRow({ flag, agents, onChanged }: Props & { flag: Flag }) {
  const { t, locale } = useT();
  const agent = agents.find((entry) => entry.id === flag.agent_id);
  const kind = KINDS[flag.kind];
  const state = {
    offen: { label: t(kind.label), color: kind.color },
    erledigt: { label: t("knowledge.flags.filter.done"), color: "text-success" },
    verworfen: { label: t("knowledge.flags.filter.discarded"), color: "" },
  }[flag.status];
  const details = [
    { label: t("knowledge.flags.description"), text: flag.description },
    { label: t("knowledge.flags.suggestion"), text: flag.suggestion },
    { label: t("knowledge.flags.sourceLabel"), text: flag.source },
    { label: t("knowledge.flags.curatorNote"), text: flag.curator_note },
  ].filter((entry) => entry.text);
  return (
    <LearnedRow
      icon={agent && <Avatar agent={agent} size="md" />}
      title={flag.topic}
      line={
        <>
          <span className={`font-medium ${state.color}`}>{state.label}</span> · {flag.agent_name}
        </>
      }
      meta={formatGoalRelative(when(flag), locale)}
    >
      {() => (
        <div className="space-y-4">
          <dl className="max-w-[46rem] space-y-3">
            {details.map((entry) => (
              <div key={entry.label}>
                <dt className="text-xs text-fg-subtle">{entry.label}</dt>
                <dd className="leading-relaxed wrap-anywhere whitespace-pre-wrap">{entry.text}</dd>
              </div>
            ))}
          </dl>
          {flag.status !== "erledigt" && <FlagAction flag={flag} onChanged={onChanged} />}
        </div>
      )}
    </LearnedRow>
  );
}

/** Verwirft eine offene Meldung oder öffnet eine verworfene wieder. */
function FlagAction({ flag, onChanged }: { flag: Flag; onChanged: () => void }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isOpen = flag.status === "offen";
  async function change() {
    setBusy(true);
    setError(null);
    try {
      await api.updateFlag(flag.id, isOpen ? "verworfen" : "offen");
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => void change()} disabled={busy} className="btn-secondary">
        {t(isOpen ? "knowledge.flags.dismiss" : "knowledge.flags.reopen")}
      </button>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
