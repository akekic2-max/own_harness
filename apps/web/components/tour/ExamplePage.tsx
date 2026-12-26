"use client";

import type { ReactNode } from "react";
import type { Agent } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { ApprovalCard } from "../ApprovalCard";
import { GoalList } from "../goals/GoalList";
import { PlusIcon } from "../Icons";
import { BotIcon } from "../knowledge/BotIcon";
import { BrandSheet } from "../knowledge/BrandSheet";
import { ChangeDetails } from "../knowledge/ChangeDetails";
import { KnowledgeNav, type SectionKey } from "../knowledge/KnowledgeNav";
import { ListRow } from "../knowledge/ListSection";
import { RuleList } from "../knowledge/RuleList";
import { TypeTile } from "../knowledge/shared";
import { approval, brand, learned, runningGoal, waitingGoal } from "./examples";
import type { TourStep } from "./steps";

const nothing = () => {};

/**
 * Ein Bereich mit erfundenen Inhalten, denn bei neuen Nutzern ist er noch leer. Gebaut ist er aus
 * denselben Teilen wie der echte. Solange die Tour läuft, lässt sich darin nichts anklicken.
 */
export function ExamplePage({ step, agents }: { step: TourStep; agents: Agent[] }) {
  if (step.area === "goals") return <Goals agents={agents} />;
  if (step.area === "approvals") return <Approvals agent={agents[0]} />;
  return <Knowledge section={step.name} agents={agents} />;
}

/** Überschrift mit dem Hinweis, dass alles darunter nur ein Beispiel ist. */
function Head({ title, children }: { title: string; children?: ReactNode }) {
  const { t } = useT();
  return (
    <header className="mb-8 flex items-center gap-3">
      <h1 className="text-3xl leading-tight font-semibold">{title}</h1>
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
  const list = { agents, onOpen: nothing };
  return (
    <>
      <Head title={t("goals.window.title")}>
        <span data-tour="newGoal" className="btn-primary inline-flex items-center gap-1.5">
          <PlusIcon className="h-4 w-4" />
          {t("goals.new.button")}
        </span>
      </Head>
      <div className="space-y-10">
        <div data-tour="question">
          <GoalList {...list} goals={[waitingGoal(t, agents[agents.length - 1])]} />
        </div>
        <div data-tour="goal">
          <GoalList {...list} goals={[runningGoal(t, agents[0])]} />
        </div>
      </div>
    </>
  );
}

function Approvals({ agent }: { agent: Agent }) {
  const { t } = useT();
  return (
    <>
      <Head title={t("chat.approvals.title")} />
      <div data-tour="approval">
        <ApprovalCard
          approval={approval(t)}
          agentName={agent.name}
          canAlways
          disabled={false}
          onDecide={nothing}
        />
      </div>
    </>
  );
}

function Knowledge({ section, agents }: { section: SectionKey; agents: Agent[] }) {
  const { t } = useT();
  return (
    <>
      <Head title={t("knowledge.window.title")} />
      <div data-tour={section} className="space-y-9">
        <KnowledgeNav section={section} onSelect={nothing} />
        {section === "brand" && (
          <BrandSheet profile={brand(t)} canEdit={false} onEdit={async () => {}} />
        )}
        {section === "rules" && (
          <RuleList rules={[t("tour.example.rule.1"), t("tour.example.rule.2")]} />
        )}
        {section === "documents" && (
          <ul className="divide-y divide-stroke">
            {[t("tour.example.document.1"), t("tour.example.document.2")].map((name) => (
              <ListRow key={name} icon={<TypeTile name={name} />} title={name} meta="">
                {() => null}
              </ListRow>
            ))}
          </ul>
        )}
        {section === "learned" && (
          <ul>
            <ListRow
              icon={<BotIcon agent={agents[0]} />}
              title={t("tour.example.learned.title")}
              line={t("tour.example.learned.reason")}
              meta=""
              startOpen
            >
              {() => <ChangeDetails change={learned(t)} title="" onChanged={nothing} />}
            </ListRow>
          </ul>
        )}
      </div>
    </>
  );
}
