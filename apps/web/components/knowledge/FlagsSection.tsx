"use client";

import { useState } from "react";
import { api, type Agent, type Flag, type FlagKind } from "@/lib/api";
import { useT, type MessageKey } from "@/lib/i18n";
import { formatRelative } from "@/lib/dates";
import { questionCard } from "../ui";
import { ListRow } from "../ListRow";
import { BotIcon } from "./BotIcon";
import { ListSection } from "./ListSection";
import { useLoaded } from "./useLoaded";
import { useSubmit } from "../useSubmit";

/** Die Schlüssel sind die Werte aus der Datenbank und deshalb Deutsch. */
const KINDS: Record<FlagKind, MessageKey> = {
  fehlt: "knowledge.flags.kind.missing",
  falsch: "knowledge.flags.kind.wrong",
  widerspruch: "knowledge.flags.kind.contradiction",
};

const loadOpen = () => api.knowledgeFlags("offen");
const loadClosed = async () => {
  const lists = await Promise.all([api.knowledgeFlags("erledigt"), api.knowledgeFlags("verworfen")]);
  return lists.flat().sort((a, b) => when(b).localeCompare(when(a)));
};
const when = (flag: Flag) => flag.resolved_at ?? flag.created_at;

type Props = { agents: Agent[]; version: number; onChanged: () => void };
type RowProps = Omit<Props, "version"> & { flag: Flag };

/** Was den Bots fehlt oder sich widerspricht, je eine Karte oben auf der Seite. */
export function OpenFlags({ version, ...props }: Props) {
  const { t } = useT();
  const open = useLoaded(loadOpen, version);
  if (!open.error && !open.data?.length) return null;
  return (
    <ListSection
      items={open.data}
      error={open.error && t("knowledge.flags.loadError", { error: open.error })}
      onRetry={open.retry}
      empty=""
      firstRows={2}
    >
      {(flag) => <FlagCard key={flag.id} flag={flag} {...props} />}
    </ListSection>
  );
}

/** Eine offene Meldung. Woher sie stammt und was der Bot vorschlägt, kommt auf Wunsch dazu. */
function FlagCard({ flag, agents, onChanged }: RowProps) {
  const { t } = useT();
  const [showSource, setShowSource] = useState(false);
  const details = detailsOf(flag).filter((entry) => entry.key !== "description");
  return (
    <li className={`mb-2 last:mb-0 ${questionCard}`}>
      <BotIcon agent={agents.find((entry) => entry.id === flag.agent_id)} size={84} />
      <div className="min-w-0 flex-1">
        <p>{t(KINDS[flag.kind], { name: flag.agent_name })}</p>
        <h2 className="mt-0.5 mb-1.5 max-w-170 text-question font-semibold wrap-anywhere">{flag.topic}</h2>
        <p className="wrap-anywhere whitespace-pre-wrap">{flag.description}</p>
        {showSource && <Details entries={details} />}
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          {details.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSource(!showSource)}
              aria-expanded={showSource}
              className="btn-secondary"
            >
              {t(showSource ? "knowledge.flags.hideSource" : "knowledge.flags.showSource")}
            </button>
          )}
          <FlagAction flag={flag} onChanged={onChanged} />
        </div>
      </div>
    </li>
  );
}

/** Erledigte und verworfene Meldungen in einer Liste, die neueste zuerst. Sie erscheint erst auf Wunsch. */
export function ClosedFlags({ version, ...props }: Props) {
  const { t } = useT();
  const [shown, setShown] = useState(false);
  if (!shown) {
    return (
      <button type="button" onClick={() => setShown(true)} className="btn-quiet -ml-3 self-start">
        {t("knowledge.flags.showClosed")}
      </button>
    );
  }
  return <ClosedList version={version} {...props} />;
}

function ClosedList({ version, ...props }: Props) {
  const { t } = useT();
  const closed = useLoaded(loadClosed, version);
  return (
    <ListSection
      title={t("knowledge.flags.closed")}
      items={closed.data}
      error={closed.error && t("knowledge.flags.loadError", { error: closed.error })}
      onRetry={closed.retry}
      empty={t("knowledge.flags.empty.closed")}
    >
      {(flag) => <ClosedRow key={flag.id} flag={flag} {...props} />}
    </ListSection>
  );
}

/** Eine abgeschlossene Meldung. Aufgeklappt stehen Beschreibung, Vorschlag und Quelle da. */
function ClosedRow({ flag, agents, onChanged }: RowProps) {
  const { t, locale } = useT();
  return (
    <ListRow
      icon={<BotIcon agent={agents.find((entry) => entry.id === flag.agent_id)} size={48} />}
      title={flag.topic}
      line={t(KINDS[flag.kind], { name: flag.agent_name })}
      meta={[
        t(flag.status === "erledigt" ? "knowledge.flags.filter.done" : "knowledge.flags.filter.discarded"),
        formatRelative(when(flag), locale),
      ].join(", ")}
    >
      {() => (
        <div className="space-y-4">
          <Details entries={detailsOf(flag)} />
          {flag.status !== "erledigt" && <FlagAction flag={flag} onChanged={onChanged} />}
        </div>
      )}
    </ListRow>
  );
}

type Detail = { key: "description" | "suggestion" | "sourceLabel" | "curatorNote"; text: string };

/** Was zu einer Meldung bekannt ist. Leere Angaben fallen heraus. */
const detailsOf = (flag: Flag): Detail[] =>
  (
    [
      { key: "description", text: flag.description },
      { key: "suggestion", text: flag.suggestion },
      { key: "sourceLabel", text: flag.source },
      { key: "curatorNote", text: flag.curator_note },
    ] as const
  ).flatMap(({ key, text }) => (text ? [{ key, text }] : []));

function Details({ entries }: { entries: Detail[] }) {
  const { t } = useT();
  return (
    <dl className="mt-3 max-w-[46rem] space-y-3">
      {entries.map(({ key, text }) => (
        <div key={key}>
          <dt className="text-sm text-fg-muted">{t(`knowledge.flags.${key}`)}</dt>
          <dd className="wrap-anywhere whitespace-pre-wrap">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Verwirft eine offene Meldung oder öffnet eine verworfene wieder. */
function FlagAction({ flag, onChanged }: { flag: Flag; onChanged: () => void }) {
  const { t } = useT();
  const { saving, hint, submit } = useSubmit();
  const isOpen = flag.status === "offen";
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void submit(async () => {
            await api.updateFlag(flag.id, isOpen ? "verworfen" : "offen");
            onChanged();
          })
        }
        disabled={saving}
        className={isOpen ? "btn-quiet text-fg!" : "btn-secondary"}
      >
        {t(isOpen ? "knowledge.flags.dismiss" : "knowledge.flags.reopen")}
      </button>
      {hint && (
        <p role="alert" className="text-sm text-danger">
          {hint.text}
        </p>
      )}
    </>
  );
}
