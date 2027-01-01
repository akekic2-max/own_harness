import type { ReactNode } from "react";
import type { Agent, ModelChoice, Provider } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { EffortSelect } from "../EffortSelect";
import { ModelSelect } from "../ModelSelect";
import { ConnectedApps } from "./ConnectedApps";
import { DeleteSection } from "./DeleteSection";
import { ImageSection } from "./ImageSection";
import { NameSection } from "./NameSection";
import { Section } from "./shared";

/** Was das Fenster an diesen Reiter weitergibt. Gespeichert wird außerhalb, damit die Seitenleiste mitzieht. */
export type GeneralActions = {
  onClose: () => void;
  onRename: (name: string) => Promise<unknown>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onFigureChange: (figure: string) => Promise<unknown>;
  onModelChange: (choice: ModelChoice) => void;
  onOpenTools: () => void;
  onOpenKnowledge: () => void;
  onDelete: () => Promise<unknown>;
};

type Props = GeneralActions & {
  agent: Agent;
  providers: Provider[];
  name: string;
  onNameChange: (name: string) => void;
  /** Die Abschnitte fürs Handy. Sie ersetzen dort die Apps und das Wissen. */
  children?: ReactNode;
};

/** Name, Aussehen, Modell und Apps des Bots, dazu das Löschen. */
export function GeneralTab(props: Props) {
  const { agent, providers } = props;
  const { t } = useT();

  return (
    <>
      <NameSection name={props.name} onNameChange={props.onNameChange} onRename={props.onRename} />

      <ImageSection
        agent={agent}
        onUploadAvatar={props.onUploadAvatar}
        onRemoveAvatar={props.onRemoveAvatar}
        onFigureChange={props.onFigureChange}
      />

      <Section label={t("agent.common.model")}>
        <div className="flex flex-wrap items-center gap-2">
          <ModelSelect
            value={agent.model}
            providers={providers}
            onChange={(choice) => props.onModelChange(choice)}
            label={t("agent.common.model")}
            variant="field"
            placement="down"
          />
          <EffortSelect
            value={agent.model}
            providers={providers}
            onChange={(choice) => props.onModelChange(choice)}
            variant="field"
            placement="down"
          />
        </div>
      </Section>

      {props.children}

      <div className="space-y-8 max-md:hidden">
        <Section
          label={t("agent.general.apps")}
          action={
            <button
              type="button"
              onClick={props.onOpenTools}
              className="text-sm font-medium text-accent hover:underline"
            >
              {t("agent.general.connectApps")}
            </button>
          }
        >
          <ConnectedApps agentId={agent.id} />
        </Section>

        <Section
          label={t("agent.general.knowledge")}
          action={
            <button
              type="button"
              onClick={props.onOpenKnowledge}
              className="text-sm font-medium text-accent hover:underline"
            >
              {t("agent.general.openKnowledge")}
            </button>
          }
        >
          <p className="text-sm text-fg-muted">{t("agent.general.knowledgeNote")}</p>
        </Section>
      </div>

      <DeleteSection agent={agent} onDelete={props.onDelete} onClose={props.onClose} />
    </>
  );
}
