"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api, type Agent, type BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { KnowledgeNav, type SectionKey } from "./knowledge/KnowledgeNav";
import { BrandPage } from "./knowledge/BrandPage";
import { RulesPage } from "./knowledge/RulesPage";
import { DocumentsPage } from "./knowledge/DocumentsPage";
import { LearnedPage } from "./knowledge/LearnedPage";
import { useKnowledgeDocuments } from "./knowledge/useKnowledgeDocuments";
import { OverlayWindow } from "./OverlayWindow";
import { PageTitle } from "./PageTitle";

/**
 * Fenster „Wissen“. Marke und Dokumente lädt dieses Fenster selbst, damit ihr Stand beim Wechsel
 * der Bereiche erhalten bleibt.
 */
export function KnowledgeWindow({ agents, onClose }: { agents: Agent[]; onClose: () => void }) {
  const { t, language } = useT();
  const [section, setSection] = useState<SectionKey>("brand");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [profile, setProfile] = useState<BrandProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Die Marke nennt, aus wie vielen Dokumenten sie stammt.
  const docs = useKnowledgeDocuments({
    active: section === "documents" || section === "brand",
  });

  useEffect(() => {
    let active = true;
    setProfileError(null);
    api
      .knowledgeBrand()
      .then((data) => {
        if (active) setProfile(data);
      })
      .catch((failure: unknown) => {
        if (active) setProfileError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [profileAttempt, language]);

  async function refreshBrand() {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const next = await api.refreshKnowledgeBrand();
      setProfile(next);
    } catch (failure: unknown) {
      setRefreshError((failure as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  // Ohne Dokumente gibt es kein Markenprofil. Dieser Weg führt direkt zur Dateiauswahl.
  function uploadFromBrand() {
    setSection("documents");
    docs.filePicker.current?.click();
  }

  // Titel und Auswahl sind überall gleich. Welche Knöpfe daneben stehen, weiß nur der Bereich selbst.
  const head = (actions?: ReactNode) => (
    <>
      <PageTitle title={t("knowledge.window.title")}>{actions}</PageTitle>
      <KnowledgeNav section={section} onSelect={setSection} />
    </>
  );

  return (
    <OverlayWindow label={t("knowledge.window.title")} onClose={onClose} scrollKey={section}>
      <input
        ref={docs.filePicker}
        type="file"
        multiple
        accept=".pdf,.docx,.txt,.md"
        hidden
        onChange={docs.chooseFiles}
      />

      {section === "brand" && (
        <BrandPage
          head={head}
          profile={profile}
          error={profileError}
          documentCount={docs.documents?.length ?? 0}
          refreshing={refreshing}
          refreshError={refreshError}
          onRefresh={() => void refreshBrand()}
          onRetry={() => setProfileAttempt((value) => value + 1)}
          onUploadDocument={uploadFromBrand}
          onEdit={async (changes) => setProfile(await api.editKnowledgeBrand(changes))}
        />
      )}
      {section === "rules" && <RulesPage head={head} />}
      {section === "documents" && <DocumentsPage head={head} docs={docs} />}
      {section === "learned" && <LearnedPage head={head} agents={agents} />}
    </OverlayWindow>
  );
}
