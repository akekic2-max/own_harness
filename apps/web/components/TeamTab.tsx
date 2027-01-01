"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Invitation, type InvitationSettings, type SharedBot, type TeamPerson } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { connection } from "@/lib/connection";
import { Field } from "./onboarding/StepCard";
import { ShareLinkForm } from "./ShareLinkForm";
import { settingsHeading } from "./ui";

/** The admin invites people and shares single bots with them. */
export function TeamTab() {
  const { t } = useT();
  const [people, setPeople] = useState<TeamPerson[]>([]);
  const [bots, setBots] = useState<SharedBot[]>([]);
  const [name, setName] = useState("");
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [links, setLinks] = useState<InvitationSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setPeople(await api.people());
    setBots(await api.teamBots());
    setLinks(await api.invitations());
  }, []);

  // Jede Änderung läuft hierüber: ausführen, Listen neu laden, Fehler anzeigen.
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setError(null);
      try {
        await action();
        await refresh();
      } catch (failure) {
        setError((failure as Error).message);
      }
    },
    [refresh],
  );

  // Ohne https-Adresse kann die App der neuen Person den Server nicht öffnen. Dann bleibt der Code zum Abtippen.
  const byLink = links?.possible ?? false;

  useEffect(() => void run(async () => undefined), [run]);

  function addPerson(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      setInvite(await api.invitePerson(name, byLink));
      setName("");
    });
  }

  return (
    <div className="space-y-8">
      <section>
        <h3 className={settingsHeading}>{t("onboarding.team.people")}</h3>
        <p className="mt-1 text-sm text-fg-muted">{t("onboarding.team.peopleText")}</p>
        <form onSubmit={addPerson} className="mt-4 flex items-end gap-2">
          <Field label={t("onboarding.team.name")} value={name} onChange={setName} />
          <button type="submit" disabled={!links} className="btn-primary">{t("onboarding.team.invite")}</button>
        </form>
        {invite && <InviteCard invitation={invite} />}
        {links?.possible && (
          <ShareLinkForm key={links.share_link} saved={links.share_link} onSaved={refresh} />
        )}
        <ul className="mt-4 space-y-2">
          {people.map((person) => (
            <li
              key={person.id}
              className="flex flex-wrap items-center gap-2 rounded-2xl surface py-2 pr-2 pl-4"
            >
              <span className="flex-1 text-sm font-medium">
                {person.name}
                {person.admin && <span className="ml-2 text-fg-muted">{t("onboarding.team.admin")}</span>}
                {(person.invited || !person.active) && (
                  <span className="ml-2 text-fg-muted">
                    {t(person.invited ? "onboarding.team.invited" : "onboarding.team.locked")}
                  </span>
                )}
              </span>
              <button
                className="btn-secondary"
                onClick={() => {
                  // Ein Admin darf fast alles. Ein Klick aus Versehen soll dafür nicht reichen.
                  const sure = person.admin || window.confirm(t("onboarding.team.confirmAdmin", { name: person.name }));
                  if (sure) void run(() => api.setAdmin(person.id, !person.admin));
                }}
              >
                {t(person.admin ? "onboarding.team.removeAdmin" : "onboarding.team.makeAdmin")}
              </button>
              <button
                className="btn-secondary"
                onClick={() => void run(async () => setInvite(await api.inviteAgain(person.id, byLink)))}
              >
                {t(byLink ? "onboarding.team.newLink" : "onboarding.team.newCode")}
              </button>
              {person.invited && (
                <button
                  className="btn-secondary"
                  onClick={() => void run(() => api.withdrawInvitation(person.id))}
                >
                  {t("onboarding.team.withdraw")}
                </button>
              )}
              {person.active && (
                <button
                  className="btn-secondary"
                  onClick={() => void run(() => api.lockPerson(person.id))}
                >
                  {t("onboarding.team.lock")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      {people.length > 0 && (
        <section>
          <h3 className={settingsHeading}>{t("onboarding.team.bots")}</h3>
          <p className="mt-1 text-sm text-fg-muted">{t("onboarding.team.botsText")}</p>
          <ul className="mt-4 space-y-2">
            {bots.map((bot) => (
              <BotRow
                key={bot.id}
                bot={bot}
                people={people}
                onShare={(ids) => void run(() => api.shareBot(bot.id, ids))}
              />
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}

/** Was die neue Person braucht: den Link oder Adresse und Code. Zu sehen ist es nur dieses eine Mal. */
function InviteCard({ invitation }: { invitation: Invitation }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const { name } = invitation;
  const byLink = "link" in invitation;
  const text = byLink
    ? invitation.link
    : t("onboarding.team.message", { address: connection().url, code: invitation.code });
  return (
    <div className="mt-4 rounded-xl border border-accent bg-card p-4">
      <p className="text-sm font-semibold">{t("onboarding.team.codeFor", { name })}</p>
      <p className="mt-1 text-sm text-fg-muted">
        {byLink ? t("onboarding.team.linkHint", { days: invitation.days, name }) : t("onboarding.team.once")}
      </p>
      {byLink && invitation.replaces && (
        <p className="mt-1 text-sm text-fg-muted">{t("onboarding.team.replaces", { name })}</p>
      )}
      <pre className="mt-3 rounded-lg bg-active p-3 text-xs break-all whitespace-pre-wrap">{text}</pre>
      <button
        className="btn-secondary mt-3"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
      >
        {copied ? t("onboarding.team.copied") : t("onboarding.team.copy")}
      </button>
    </div>
  );
}

/**
 * Ein Bot mit Häkchen für alle, die ihn mitbenutzen dürfen. Der Besitzer fehlt, er darf es immer.
 */
function BotRow(props: {
  bot: SharedBot;
  people: TeamPerson[];
  onShare: (personIds: string[]) => void;
}) {
  const { t } = useT();
  const { bot } = props;
  const others = props.people.filter((person) => person.id !== bot.owner_id);
  return (
    <li className="rounded-2xl surface px-4 py-3">
      <p className="text-sm font-medium">
        {bot.name}
        <span className="ml-2 font-normal text-fg-muted">
          {t("onboarding.team.owner", { name: bot.owner })}
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
        {others.map((person) => {
          const shared = bot.shared_with.includes(person.id);
          return (
            <label key={person.id} className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={shared}
                onChange={() =>
                  props.onShare(
                    shared
                      ? bot.shared_with.filter((id) => id !== person.id)
                      : [...bot.shared_with, person.id],
                  )
                }
              />
              {person.name}
            </label>
          );
        })}
      </div>
    </li>
  );
}
