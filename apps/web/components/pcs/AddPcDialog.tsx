"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { NearbyPc } from "@/lib/api";
import { agentUrl, isUnreachable } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { addPc, CODE_LENGTH, listPcs, switchTo, type Pc } from "@/lib/pcs";
import { useNearbyPcs } from "@/lib/useNearbyPcs";
import { CheckIcon, CloseIcon, PcIcon } from "../Icons";
import { Field } from "../onboarding/StepCard";
import { choiceCard, dialogBackdrop, iconButton } from "../ui";
import { DigitField } from "./DigitField";

/**
 * Nimmt einen weiteren PC auf: aus den gefundenen wählen, den kurzen Code eintippen, fertig. Danach sind gleich
 * seine Bots zu sehen. Findet die Suche nichts, geht es auch mit einer Adresse, etwa für einen Server.
 * Mit `again` ist ein bekannter PC schon gewählt, dessen Zugangscode nicht mehr gilt.
 */
export function AddPcDialog({ again, onClose }: { again?: Pc; onClose: () => void }) {
  const { t } = useT();
  const [manual, setManual] = useState(false);
  const [address, setAddress] = useState(again?.url ?? "");
  const [picked, setPicked] = useState<NearbyPc | null>(again ?? null);
  const [code, setCode] = useState("");
  const [name, setName] = useState(again?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Escape schließt nur diesen Dialog, auch wenn er über den Einstellungen liegt.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Der Name steht gleich im Feld und lässt sich dort ändern. Ein bekannter PC behält seinen.
  const pick = useCallback((pc: NearbyPc) => {
    setPicked(pc);
    setName(listPcs().find((known) => known.url === pc.url)?.name || pc.name);
  }, []);

  async function connect(event: FormEvent) {
    event.preventDefault();
    const url = manual ? agentUrl(address) : picked?.url;
    if (!url) {
      setError(t("onboarding.connect.badAddress"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      switchTo(await addPc(name.trim(), url, code.trim()));
    } catch (failure) {
      setError(isUnreachable(failure) ? t("pcs.add.unreachable") : (failure as Error).message);
      setBusy(false);
    }
  }

  const complete = name.trim() && (manual ? address.trim() && code.trim() : picked && code.length === CODE_LENGTH);
  return (
    <div className={`${dialogBackdrop} z-70`}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t("pcs.add")}
        onSubmit={(event) => void connect(event)}
        className="max-h-full w-full max-w-140 animate-rise space-y-6 overflow-y-auto rounded-3xl bg-raised p-7 text-fg shadow-dialog"
      >
        <header className="flex items-center justify-between">
          <h2 className="text-2xl font-bold">{t("pcs.add")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className={iconButton}>
            <CloseIcon className="h-5 w-5" />
          </button>
        </header>
        {manual ? (
          <>
            <Field label={t("pcs.add.address")} value={address} onChange={setAddress} />
            <Field label={t("pcs.add.manualCode")} value={code} onChange={setCode} />
          </>
        ) : (
          <>
            <NearbyPcs picked={picked} onPick={pick} />
            <div>
              <DigitField label={t("pcs.add.code")} value={code} onChange={setCode} />
              <p className="mt-2.5 text-sm text-fg-muted">{t("pcs.add.codeHint")}</p>
            </div>
          </>
        )}
        <Field label={t("pcs.add.name")} value={name} maxLength={40} onChange={setName} />
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <footer className="flex items-center justify-between gap-3">
          <button
            type="button"
            className="btn-quiet -ml-4"
            onClick={() => {
              setManual(!manual);
              setCode("");
              setError(null);
            }}
          >
            {t(manual ? "pcs.add.search" : "pcs.add.manual")}
          </button>
          <button type="submit" disabled={busy || !complete} className="btn-primary">
            {t(busy ? "pcs.add.busy" : "pcs.add.go")}
          </button>
        </footer>
      </form>
    </div>
  );
}

/**
 * Die PCs, auf denen gerade eine Harness antwortet. Der erste neue ist schon gewählt. Bekannte stehen auch da, falls
 * dort der Zugangscode erneuert wurde.
 */
function NearbyPcs({ picked, onPick }: { picked: NearbyPc | null; onPick: (pc: NearbyPc) => void }) {
  const { t } = useT();
  const { found, problem } = useNearbyPcs();
  const [known] = useState(() => listPcs().map((pc) => pc.url));
  const firstNew = found?.find((pc) => !known.includes(pc.url));

  useEffect(() => {
    if (!picked && firstNew) onPick(firstNew);
  }, [picked, firstNew, onPick]);

  const note = () => {
    if (!found) return t("pcs.add.searching");
    // Gesucht wird vom eigenen Agent aus. Läuft er nicht, hilft nur die Adresse.
    if (problem) return isUnreachable(problem) ? t("pcs.add.cannotSearch") : problem.message;
    return firstNew || picked ? null : t("pcs.add.none");
  };
  const text = note();
  return (
    <div className="space-y-2">
      {text && <p role="status" className="text-sm text-fg-muted">{text}</p>}
      {found && found.length > 0 && <p className="text-sm font-medium">{t("pcs.add.found")}</p>}
      {found?.map((pc) => (
        <button
          key={pc.url}
          type="button"
          aria-pressed={pc.url === picked?.url}
          onClick={() => onPick(pc)}
          className={`flex w-full items-center gap-3.5 px-4 py-3.5 text-left ${choiceCard}`}
        >
          <PcIcon className="h-6 w-6 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-base font-semibold">{pc.name}</span>
          {known.includes(pc.url) && <span className="text-sm text-fg-muted">{t("pcs.add.known")}</span>}
          {pc.url === picked?.url && <CheckIcon className="h-5 w-5 shrink-0" />}
        </button>
      ))}
    </div>
  );
}
