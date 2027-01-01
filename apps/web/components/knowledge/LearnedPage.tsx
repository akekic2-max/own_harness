"use client";

import { useCallback, useState } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { CareBar } from "./CareBar";
import { ChangesSection } from "./ChangesSection";
import { ClosedFlags, OpenFlags } from "./FlagsSection";
import type { PageHead } from "./shared";
import { useCurator } from "./useCurator";

type Props = { head: PageHead; agents: Agent[] };

/** What the bots learned about the company, what they still miss and how it is kept up to date. */
export function LearnedPage(props: Props) {
  // Meldungen und Pflege stammen aus Chats und sind deshalb Sache des Admins.
  return useMe().is_admin ? <AdminPage {...props} /> : <MemberPage {...props} />;
}

function MemberPage({ head, agents }: Props) {
  return (
    <>
      {head()}
      <ChangesSection agents={agents} version={0} onChanged={() => {}} />
    </>
  );
}

function AdminPage({ head, agents }: Props) {
  const { t } = useT();
  // Jede Änderung kann Themen, Meldungen und Verlauf betreffen, darum lädt alles gemeinsam neu.
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  const care = useCurator(reload);
  const running = care.curator?.running ?? false;
  const lists = { agents, version, onChanged: reload };
  return (
    <>
      {head(
        <button
          type="button"
          onClick={() => void care.run()}
          disabled={!care.curator || care.saving || running}
          className="btn-primary btn-large"
        >
          {t(running ? "knowledge.curator.running" : "knowledge.curator.runNow")}
        </button>,
      )}
      <OpenFlags {...lists} />
      <ChangesSection {...lists} />
      <ClosedFlags {...lists} />
      <CareBar {...care} />
    </>
  );
}
