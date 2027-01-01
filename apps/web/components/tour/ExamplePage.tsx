"use client";

import type { ReactNode } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ApprovalCard } from "../ApprovalCard";
import { GoalList } from "../goals/GoalList";
import { PlusIcon } from "../Icons";
import { KnowledgeNav } from "../knowledge/KnowledgeNav";
import { RuleList } from "../knowledge/RuleList";
import { approval, runningGoal, waitingGoal } from "./examples";

/** The areas the tour explains, one step each. The names match the areas of the main screen. */
export const TOUR_AREAS = ["goals", "approvals", "knowledge"] as const;

export type TourArea = (typeof TOUR_AREAS)[number];

const nothing = () => {};

/**
 * Ein Bereich mit erfundenen Inhalten, denn bei neuen Nutzern ist er noch leer. Gebaut ist er aus
 * denselben Teilen wie der echte. `data-tour` markiert, was die Tour hervorhebt. Solange sie läuft,
 * lässt sich darin nichts anklicken.
 */
export function ExamplePage({ area, agents }: { area: TourArea; agents: Agent[] }) {
  if (area === "goals") return <Goals agents={agents} />;
  if (area === "approvals") return <Approvals agent={agents[0]} />;
  return <Knowledge />;
}

/** Überschrift mit dem Hinweis, dass alles darunter nur ein Beispiel ist. */
function Head({ title, children }: { title: string; children?: ReactNode }) {
  const { t } = useT();
  return (
    <header className="mb-8 flex items-center gap-3">
      <h1 className="text-3xl leading-tight font-bold">{title}</h1>
      <span className="rounded-full bg-warning/12 px-2.5 py-0.5 text-xs font-medium text-warning">
        {t("tour.example")}
      </span>
      <span className="flex-1" />
      {children}
    </header>
  );
}

function Goals({ agents }: { agents: Agent[] }) {
  const { t } = useT();
  return (
    <>
      <Head title={t("goals.window.title")}>
        <span className="btn-primary inline-flex items-center gap-1.5">
          <PlusIcon className="h-4 w-4" />
          {t("goals.new.button")}
        </span>
      </Head>
      <div data-tour>
        <GoalList
          goals={[waitingGoal(t, agents[agents.length - 1]), runningGoal(t, agents[0])]}
          onOpen={nothing}
          onChanged={async () => {}}
        />
      </div>
    </>
  );
}

function Approvals({ agent }: { agent: Agent }) {
  const { t } = useT();
  return (
    <>
      <Head title={t("chat.approvals.title")} />
      <div data-tour>
        <ApprovalCard
          approval={approval(t)}
          agentName={agent.name}
          canAlways={agent.owned}
          disabled={false}
          onDecide={nothing}
        />
      </div>
    </>
  );
}

/** Die Regeln stehen stellvertretend für alle Reiter, denn sie versteht man auf einen Blick. */
function Knowledge() {
  const { t } = useT();
  return (
    <>
      <Head title={t("knowledge.window.title")} />
      <div data-tour className="space-y-9">
        <KnowledgeNav section="rules" onSelect={nothing} />
        <RuleList rules={[t("tour.example.rule.1"), t("tour.example.rule.2")]} />
      </div>
    </>
  );
}
