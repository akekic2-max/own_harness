import type { ReactNode } from "react";
import type { Agent, AgentPatch, ModelChoice, Provider } from "@/lib/api";
import { agentTask } from "@/lib/conversations";
import { figureOf, figureText } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { EffortSelect } from "../EffortSelect";
import { FigurePicker } from "../FigurePicker";
import { AppsIcon, BookIcon, BotIcon } from "../Icons";
import { ModelSelect } from "../ModelSelect";
import { formField, formLabel } from "../ui";
import { ActionRow } from "../ActionRow";
import { DeleteButton } from "./DeleteButton";
import { ImageRow } from "./ImageRow";
import { StatusText } from "../StatusText";
import { useConnectedApps } from "./useConnectedApps";
import { useSubmit } from "../useSubmit";

/** Was das Fenster an diesen Reiter weitergibt. Gespeichert wird außerhalb, damit die Seitenleiste mitzieht. */
export type GeneralActions = {
  onClose: () => void;
  onSave: (patch: AgentPatch) => Promise<unknown>;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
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
  title: string;
  onTitleChange: (title: string) => void;
  /** Die Abschnitte fürs Handy. Sie ersetzen dort die Apps und das Wissen. */
  children?: ReactNode;
};

/** Name, Aussehen, Apps, Wissen und Modell des Bots, dazu das Löschen. */
export function GeneralTab(props: Props) {
  const { agent, providers, name, title } = props;
  const { t } = useT();
  const { saving, hint, setHint, submit } = useSubmit();
  const apps = useConnectedApps(agent.id);

  // Name und Titel gelten erst mit „Speichern“. Alles andere auf der Seite wirkt sofort.
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !title.trim()) {
      return setHint({ text: t("agent.general.required"), error: true });
    }
    void submit(
      () => props.onSave({ name, ...(agent.custom && title !== agentTask(agent) && { tagline: title }) }),
      t("agent.common.saved"),
    );
  }

  async function changeFigure(figure: string) {
    setHint(null);
    try {
      await props.onSave({ figure });
    } catch (failure) {
      setHint({ text: (failure as Error).message, error: true });
    }
  }

  const model = {
    value: agent.model,
    providers,
    onChange: props.onModelChange,
    variant: "field",
    placement: "up",
  } as const;
  return (
    <form onSubmit={save} className="flex flex-1 flex-col">
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <label>
          <span className={formLabel}>{t("agent.common.name")}</span>
          <input
            value={name}
            onChange={(event) => props.onNameChange(event.target.value)}
            maxLength={60}
            className={formField}
          />
        </label>
        {/* Den Titel eines mitgelieferten Bots bestimmt seine Vorlage. */}
        <label title={agent.custom ? undefined : t("agent.general.titleFixed")}>
          <span className={formLabel}>{t("agent.common.title")}</span>
          <input
            value={title}
            onChange={(event) => props.onTitleChange(event.target.value)}
            maxLength={120}
            disabled={!agent.custom}
            className={`disabled:text-fg-muted ${formField}`}
          />
        </label>
      </div>

      {/* Ein eigenes Bild verdeckt die Figur, dann gibt es hier nichts auszuwählen. */}
      {!agent.avatar_url && (
        <div className="mb-5">
          <FigurePicker
            figure={figureOf(agent)}
            color={agent.template.color}
            onChange={(figure) => void changeFigure(figureText(figure))}
          />
        </div>
      )}

      {props.children}
      <div className="mt-1 max-md:hidden">
        <ActionRow icon={<AppsIcon />} title={t("agent.general.apps")} text={apps}>
          <button type="button" onClick={props.onOpenTools} className="btn-secondary">
            {t("agent.general.connectApps")}
          </button>
        </ActionRow>
        <ActionRow
          icon={<BookIcon />}
          title={t("agent.general.knowledge")}
          text={t("agent.general.knowledgeNote")}
        >
          <button type="button" onClick={props.onOpenKnowledge} className="btn-secondary">
            {t("agent.general.openKnowledge")}
          </button>
        </ActionRow>
      </div>
      <ActionRow icon={<BotIcon />} title={t("agent.common.model")} text={t("agent.general.modelNote")}>
        <ModelSelect {...model} label={t("agent.common.model")} />
        <EffortSelect {...model} />
      </ActionRow>
      <ImageRow
        agent={agent}
        onUploadAvatar={props.onUploadAvatar}
        onRemoveAvatar={props.onRemoveAvatar}
      />

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-6">
        <DeleteButton agent={agent} onDelete={props.onDelete} onClose={props.onClose} />
        <StatusText hint={hint} />
        <button type="submit" disabled={saving} className="btn-primary btn-large">
          {t(saving ? "agent.common.saving" : "agent.common.save")}
        </button>
      </div>
    </form>
  );
}
