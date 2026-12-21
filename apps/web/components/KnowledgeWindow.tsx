"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type BrandProfile, type KnowledgeOverview } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { CloseIcon } from "./Icons";
import {
  KnowledgeNav,
  type SectionKey,
} from "./knowledge/KnowledgeNav";
import { OverviewPage } from "./knowledge/OverviewPage";
import {
  ColorsPage,
  FontsPage,
  GuidelinesPage,
  TonePage,
} from "./knowledge/BrandDetailPages";
import { RulesPage } from "./knowledge/RulesPage";
import { DocumentsPage } from "./knowledge/DocumentsPage";
import { FachwissenPage } from "./knowledge/FachwissenPage";
import { FlagsPage } from "./knowledge/FlagsPage";
import { CuratorPage } from "./knowledge/CuratorPage";
import { useKnowledgeDocuments } from "./knowledge/useKnowledgeDocuments";
import { BotsPage } from "./knowledge/InfoPages";
import type { HintState } from "./knowledge/shared";

export function KnowledgeWindow({ onClose }: { onClose: () => void }) {
  const { t, language } = useT();
  const [section, setSection] = useState<SectionKey>("overview");
  const [overviewRefresh, setOverviewRefresh] = useState(0);
  const [overviewAttempt, setOverviewAttempt] = useState(0);
  const [overview, setOverview] = useState<KnowledgeOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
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
  const [fachwissenRefresh, setFachwissenRefresh] = useState(0);

  const refreshOpenFlags = useCallback(() => {
    api
      .curator()
      .then((next) => setOpenFlags(next.open_flags))
      .catch(() => {
        // Zähler bleibt beim letzten bekannten Stand.
      });
  }, [language]);
  const refreshKnowledge = useCallback(() => {
    setFachwissenRefresh((value) => value + 1);
  }, []);

  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const scroller = useRef<HTMLDivElement>(null);

  const docs = useKnowledgeDocuments({
    active: section === "documents",
    onChanged: () => setOverviewRefresh((value) => value + 1),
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
    setOverviewError(null);
    api
      .knowledgeOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((failure: unknown) => {
        if (active) setOverviewError((failure as Error).message);
      });
    return () => {
      active = false;
    };
  }, [overviewRefresh, overviewAttempt, language]);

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
      setOverviewRefresh((value) => value + 1);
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
      setOverviewRefresh((value) => value + 1);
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

  function uploadFromOverview() {
    setSection("documents");
    docs.filePicker.current?.click();
  }

  const brandPages = {
    profile,
    error: profileError,
    refreshing,
    refreshError,
    onRefresh: () => void refreshBrand(),
    onRetry: () => setProfileAttempt((value) => value + 1),
  };

  const bannerGradient =
    "linear-gradient(120deg, color-mix(in srgb, var(--accent) 28%, black) 0%, color-mix(in srgb, var(--accent) 12%, black) 60%, color-mix(in srgb, var(--accent) 22%, black) 100%)";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("knowledge.window.title")}
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full shrink-0" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label={t("knowledge.window.close")}
          title={t("knowledge.window.close")}
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-chrome/70 text-fg hover:bg-chrome"
        >
          <CloseIcon />
        </button>
      </div>

      <input
        ref={docs.filePicker}
        type="file"
        multiple
        accept=".pdf,.docx,.txt,.md"
        hidden
        onChange={docs.chooseFiles}
      />

      <div ref={scroller} className="relative z-10 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[80rem] px-6 pb-16">
          <h1 className="mt-3 text-2xl font-semibold">{t("knowledge.window.title")}</h1>
          <p className="mt-1 text-sm text-fg-muted">{t("knowledge.window.subtitle")}</p>

          <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
            <KnowledgeNav section={section} onSelect={selectSection} openFlags={openFlags} />

            <div className="min-w-0 flex-1 lg:max-w-[60rem]">
              {section === "overview" && (
                <OverviewPage
                  overview={overview}
                  overviewError={overviewError}
                  onRetryOverview={() => setOverviewAttempt((value) => value + 1)}
                  profile={profile}
                  profileError={profileError}
                  onRetryProfile={() => setProfileAttempt((value) => value + 1)}
                  refreshing={refreshing}
                  refreshError={refreshError}
                  onRefresh={() => void refreshBrand()}
                  onUploadDocument={uploadFromOverview}
                  onNavigate={selectSection}
                />
              )}

              {section === "colors" && <ColorsPage {...brandPages} />}
              {section === "fonts" && <FontsPage {...brandPages} />}
              {section === "tone" && <TonePage {...brandPages} />}
              {section === "guidelines" && <GuidelinesPage {...brandPages} />}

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

              {section === "fachwissen" && <FachwissenPage refreshKey={fachwissenRefresh} />}

              {section === "meldungen" && <FlagsPage onChanged={refreshOpenFlags} />}

              {section === "curator" && (
                <CuratorPage
                  onOpenFlags={setOpenFlags}
                  onKnowledgeChanged={refreshKnowledge}
                />
              )}

              {section === "bots" && (
                <BotsPage
                  overview={overview}
                  error={overviewError}
                  onRetry={() => setOverviewAttempt((value) => value + 1)}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
