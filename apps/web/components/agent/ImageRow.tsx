import { useRef } from "react";
import type { Agent } from "@/lib/api";
import { cropToSquarePng } from "@/lib/cropImage";
import { useT } from "@/lib/i18n";
import { UploadIcon } from "../Icons";
import { ActionRow } from "../ActionRow";
import { StatusText } from "../StatusText";
import { useSubmit } from "../useSubmit";

type Props = {
  agent: Agent;
  onUploadAvatar: (file: File) => Promise<unknown>;
  onRemoveAvatar: () => Promise<unknown>;
};

/** Ein eigenes Bild, das die Figur des Bots ersetzt. */
export function ImageRow({ agent, onUploadAvatar, onRemoveAvatar }: Props) {
  const { t } = useT();
  const { saving, hint, submit } = useSubmit();
  const picker = useRef<HTMLInputElement>(null);

  // Das Bild wird vor dem Hochladen quadratisch zugeschnitten und verkleinert.
  function choose(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void submit(async () => {
      const blob = await cropToSquarePng(file, t);
      await onUploadAvatar(new File([blob], "avatar.png", { type: "image/png" }));
    }, t("agent.common.saved"));
  }

  return (
    <>
      <input ref={picker} type="file" accept="image/*" hidden onChange={choose} />
      <ActionRow icon={<UploadIcon />} title={t("agent.general.image")} text={t(agent.avatar_url ? "agent.figure.hidden" : "agent.general.imageHint")}>
        {agent.avatar_url && (
          <button
            type="button"
            onClick={() => void submit(onRemoveAvatar, t("agent.general.imageRemoved"))}
            disabled={saving}
            className="btn-quiet"
          >
            {t("agent.common.remove")}
          </button>
        )}
        <button
          type="button"
          onClick={() => picker.current?.click()}
          disabled={saving}
          className="btn-secondary"
        >
          {t(saving ? "agent.common.saving" : "agent.general.chooseImage")}
        </button>
      </ActionRow>
      <StatusText hint={hint} />
    </>
  );
}
