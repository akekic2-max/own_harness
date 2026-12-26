import type { Figure } from "@/lib/creature";
import { useT } from "@/lib/i18n";
import { Creature } from "../Creature";
import { AskPage } from "./AskPage";

const MIN_LENGTH = 20;

// Noch gibt es den neuen Bot nicht. Die Gruppe zeigt, wie verschieden Bots aussehen können.
const CREW: { figure: Figure; color: string; size: string }[] = [
  { figure: { shape: "clover", face: "happy" }, color: "#16a34a", size: "h-12 w-12 sm:h-16 sm:w-16" },
  { figure: { shape: "mountain", face: "beaming" }, color: "#2563eb", size: "h-17 w-17 sm:h-22 sm:w-22" },
  { figure: { shape: "ball", face: "friendly" }, color: "#7c3aed", size: "h-22 w-22 sm:h-28 sm:w-28" },
  { figure: { shape: "bell", face: "wink" }, color: "#d97706", size: "h-17 w-17 sm:h-22 sm:w-22" },
  { figure: { shape: "egg", face: "relaxed" }, color: "#db2777", size: "h-12 w-12 sm:h-16 sm:w-16" },
];

/** Schritt 1: Man beschreibt den Bot in eigenen Worten. */
export function DescribeStep({
  value,
  busy,
  error,
  onChange,
  onNext,
}: {
  value: string;
  busy: boolean;
  error: string | null;
  onChange: (value: string) => void;
  onNext: () => void;
}) {
  const { t } = useT();
  const length = value.trim().length;
  const tooShort = length < MIN_LENGTH;
  return (
    <AskPage
      step={1}
      picture={
        <div className="flex items-end justify-center">
          {CREW.map(({ figure, color, size }) => (
            <Creature
              key={figure.shape}
              figure={figure}
              color={color}
              // Nur die große Figur in der Mitte denkt nach.
              working={busy && figure.shape === "ball"}
              className={`${size} -mx-1.5`}
            />
          ))}
        </div>
      }
      title={t("agent.new.heading")}
      hint={t("agent.new.headingHint")}
      value={value}
      placeholder={t("agent.new.placeholder")}
      maxLength={2000}
      button={t("agent.new.continue")}
      note={length > 0 && tooShort ? t("agent.new.minChars") : undefined}
      blocked={tooShort}
      busyText={busy ? t("agent.new.thinking") : undefined}
      error={error}
      onChange={onChange}
      onNext={onNext}
    />
  );
}
