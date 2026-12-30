import { useRef, useState } from "react";
import type { Agent } from "@/lib/api";
import { figureOf, figureText } from "@/lib/creature";
import { cropToSquarePng } from "@/lib/cropImage";
import { useT } from "@/lib/i18n";
import { FigurePicker } from "../FigurePicker";
import { Section, StatusText, type Hint } from "./shared";

type Props = {
  agent: Agent;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
  onFigureChange: (figure: string) => Promise<unknown>;
};

/** Aussehen des Bots: ein eigenes Bild oder eine der Figuren. */
export function ImageSection(props: Props) {
  const { t } = useT();
  const { agent } = props;
  const [hint, setHint] = useState<Hint>(null);
  const [saving, setSaving] = useState(false);
  const avatarPicker = useRef<HTMLInputElement>(null);

  // Das Bild wird vor dem Hochladen quadratisch zugeschnitten und verkleinert.
  async function chooseAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setSaving(true);
    setHint(null);
    try {
      const blob = await cropToSquarePng(file, t);
      await props.onUploadAvatar(new File([blob], "avatar.png", { type: "image/png" }));
      setHint({ text: t("agent.common.saved"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function changeFigure(figure: string) {
    setHint(null);
    try {
      await props.onFigureChange(figure);
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    }
  }

  async function removeAvatar() {
    setSaving(true);
    setHint(null);
    try {
      await props.onRemoveAvatar();
      setHint({ text: t("agent.general.imageRemoved"), error: false });
    } catch (error) {
      setHint({ text: (error as Error).message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section label={t("agent.general.image")}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={avatarPicker}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => void chooseAvatar(event)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => avatarPicker.current?.click()}
              disabled={saving}
              className="btn-secondary"
            >
              {saving ? t("agent.common.saving") : t("agent.general.chooseImage")}
            </button>
            {agent.avatar_url && (
              <button
                type="button"
                onClick={() => void removeAvatar()}
                disabled={saving}
                className="btn-secondary"
              >
                {t("agent.common.remove")}
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-fg-muted">{t("agent.general.imageHint")}</p>
        {/* Ein eigenes Bild verdeckt die Figur. Der Hinweis zeigt, wie man zur Auswahl kommt. */}
        {agent.avatar_url ? (
          <p className="text-xs text-fg-muted">{t("agent.figure.hidden")}</p>
        ) : (
          <>
            <FigurePicker
              figure={figureOf(agent)}
              color={agent.template.color}
              onChange={(figure) => void changeFigure(figureText(figure))}
            />
            <p className="text-xs text-fg-muted">{t("agent.figure.hint")}</p>
          </>
        )}
        <StatusText hint={hint} />
      </div>
    </Section>
  );
}
