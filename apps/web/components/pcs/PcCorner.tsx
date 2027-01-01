"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { currentPc, listPcs, usesOtherPc } from "@/lib/pcs";
import { AccountMenu } from "../AccountMenu";
import { AddPcDialog } from "./AddPcDialog";
import { PcSection } from "./PcSection";

// Beim gewöhnlichen Start ist die App schneller da. Dann soll nichts kurz aufblitzen.
const DELAY_MS = 1000;

/**
 * Das Menü mit den PCs, solange die Spalte links nicht zu sehen ist: wenn ein PC nicht antwortet oder dort noch die
 * Einrichtung fehlt. Sonst käme man von dort nicht mehr zurück. Wer nur einen PC hat, sieht es nicht.
 */
export function PcCorner() {
  const { t } = useT();
  const [shown, setShown] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShown(listPcs().length > 1), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!shown) return null;
  const name = usesOtherPc() ? currentPc().name : t("pcs.this");
  return (
    <>
      <div className="fixed bottom-3 left-3 z-60 max-w-(--sidebar-width)">
        <AccountMenu name={name} subline={t("pcs.title")} label={t("pcs.switch", { pc: name })}>
          <PcSection onAdd={() => setAdding(true)} />
        </AccountMenu>
      </div>
      {adding && <AddPcDialog onClose={() => setAdding(false)} />}
    </>
  );
}
