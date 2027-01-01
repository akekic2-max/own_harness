import { useT } from "@/lib/i18n";
import type { DictationStatus } from "@/lib/dictation/useDictation";
import { MicrophoneIcon } from "./Icons";

/** Mikrofon im Eingabefeld: ein Klick startet das Diktat, der nächste beendet es. */
export function DictateButton({ status, onClick }: { status: DictationStatus; onClick: () => void }) {
  const { t } = useT();
  const recording = status === "recording";
  const label = t(recording ? "chat.dictate.stop" : "chat.dictate.start");

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!recording && status !== "idle"}
      aria-label={label}
      aria-pressed={recording}
      title={label}
      className={`flex h-10 w-10 [&>svg]:size-5 shrink-0 items-center justify-center rounded-full disabled:animate-pulse ${
        recording ? "bg-danger/15 text-danger" : "text-fg-muted hover:bg-hover hover:text-fg"
      }`}
    >
      <MicrophoneIcon />
    </button>
  );
}
