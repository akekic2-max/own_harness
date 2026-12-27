import { useT } from "@/lib/i18n";
import { EmptyHint } from "../EmptyHint";

/**
 * Hinweis nach dem Anlegen: Ohne Routine oder Ziel wartet ein Bot, bis man ihm schreibt. Das sieht
 * man ihm sonst nicht an.
 */
export function AutonomyHint({
  name,
  onRoutine,
  onGoal,
}: {
  name: string;
  onRoutine: () => void;
  onGoal: () => void;
}) {
  const { t } = useT();
  return (
    <EmptyHint title={t("agent.new.autonomy", { name })} text={t("agent.new.autonomyText")}>
      <button type="button" className="btn-secondary" onClick={onRoutine}>
        {t("agent.new.addRoutine")}
      </button>
      <button type="button" className="btn-secondary" onClick={onGoal}>
        {t("agent.new.addGoal")}
      </button>
    </EmptyHint>
  );
}
