"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type BrandProfile } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useMe } from "@/lib/me";
import { CloseIcon } from "./Icons";
import {
  KnowledgeNav,
  type SectionKey,
} from "./knowledge/KnowledgeNav";
import { BrandBoard, BrandCalm } from "./prototype/BrandDraft";
import { BrandPage } from "./knowledge/BrandPage";
import { RulesPage } from "./knowledge/RulesPage";
import { DocumentsPage } from "./knowledge/DocumentsPage";
import { LearnedPage } from "./knowledge/LearnedPage";
import { useKnowledgeDocuments } from "./knowledge/useKnowledgeDocuments";
import type { HintState } from "./knowledge/shared";
import { APP_COLOR, showsVariantB, tint, windowCloseButton, windowPane } from "./ui";

export function KnowledgeWindow({ onClose }: { onClose: () => void }) {
  const { t, language } = useT();
  const { is_admin: isAdmin } = useMe();
  const [section, setSection] = useState<SectionKey>("brand");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [profile, setProfile] = useState<BrandProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const [rules, setRules] = useState("");
  const [rulesLoading, setRulesLoading] = useState(false);
  const [rulesSaving, setRulesSaving] = useState(false);
  const [rulesHint, setRulesHint] = useState<HintState>(null);
  const [openFlags, setOpenFlags] = useState(0);

  // Meldungen sieht nur der Admin, andere brauchen den Zähler nicht.
  const refreshOpenFlags = useCallback(() => {
    if (!isAdmin) return;
    api
      .curator()
      .then((next) => setOpenFlags(next.open_flags))
      .catch(() => {
        // Zähler bleibt beim letzten bekannten Stand.
      });
  }, [language, isAdmin]);

  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const scroller = useRef<HTMLDivElement>(null);

  // Die Marke nennt, aus wie vielen Dokumenten sie stammt.
  const docs = useKnowledgeDocuments({
    active: section === "documents" || section === "brand",
  });

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [section]);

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

  useEffect(() => {
    refreshOpenFlags();
  }, [refreshOpenFlags]);

  useEffect(() => {
    if (section !== "rules") return;
    let active = true;
    setRulesLoading(true);
    api
      .knowledgeRules()
      .then((data) => {
        if (!active) return;
        setRules(data.content);
        setRulesHint(null);
      })
      .catch((error: unknown) => {
        if (active) setRulesHint({ text: (error as Error).message, error: true });
      })
      .finally(() => {
        if (active) setRulesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [section, language]);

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

  async function saveRules() {
    setRulesSaving(true);
    setRulesHint(null);
    try {
      await api.saveKnowledgeRules(rules);
      setRulesHint({ text: t("knowledge.shared.saved"), error: false });
    } catch (error) {
      setRulesHint({ text: (error as Error).message, error: true });
    } finally {
      setRulesSaving(false);
    }
  }

  function selectSection(next: SectionKey) {
    if (next === section) {
      scroller.current?.scrollTo({ top: 0 });
      return;
    }
    setSection(next);
  }

  function uploadFromBrand() {
    setSection("documents");
    docs.filePicker.current?.click();
  }

  const Brand = showsVariantB() ? BrandBoard : BrandCalm;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("knowledge.window.title")}
      style={{ ...tint(APP_COLOR), backgroundColor: "var(--pane)" }}
      className={windowPane}
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        aria-label={t("knowledge.window.close")}
        title={t("knowledge.window.close")}
        className={`absolute! ${windowCloseButton}`}
      >
        <CloseIcon />
      </button>

      <input
        ref={docs.filePicker}
        type="file"
        multiple
        accept=".pdf,.docx,.txt,.md"
        hidden
        onChange={docs.chooseFiles}
      />

      <div ref={scroller} className="relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto w-full relative max-w-[64rem] px-10 pt-12 pb-16">
          <h1 className="text-3xl font-semibold">{t("knowledge.window.title")}</h1>
          <p className="mt-1 text-sm text-fg-muted">{t("knowledge.window.subtitle")}</p>

          <div className="mt-6 space-y-9">
            <KnowledgeNav section={section} onSelect={selectSection} openFlags={openFlags} />

            <div className="min-w-0">
              {section === "brand" &&
                (profile?.brand_name ? (
                  <Brand
                    profile={profile}
                    documentCount={docs.documents?.length ?? 0}
                    onRefresh={() => void refreshBrand()}
                  />
                ) : (
                  <BrandPage
                    profile={profile}
                    error={profileError}
                    documentCount={docs.documents?.length ?? 0}
                    refreshing={refreshing}
                    refreshError={refreshError}
                    onRefresh={() => void refreshBrand()}
                    onRetry={() => setProfileAttempt((value) => value + 1)}
                    onUploadDocument={uploadFromBrand}
                  />
                ))}

              {section === "rules" && (
                <RulesPage
                  rules={rules}
                  loading={rulesLoading}
                  saving={rulesSaving}
                  hint={rulesHint}
                  onRulesChange={setRules}
                  onSave={() => void saveRules()}
                />
              )}

              {section === "documents" && <DocumentsPage docs={docs} />}

              {section === "learned" && (
                <LearnedPage onOpenFlags={setOpenFlags} onFlagsChanged={refreshOpenFlags} />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
