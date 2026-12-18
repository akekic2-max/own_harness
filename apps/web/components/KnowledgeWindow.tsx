"use client";

import { useEffect, useRef, useState } from "react";
import { api, type BrandProfile, type KnowledgeOverview } from "@/lib/api";
import { CloseIcon } from "./Icons";
import {
  KnowledgeNav,
  type NavCounts,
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
import { useKnowledgeDocuments } from "./knowledge/useKnowledgeDocuments";
import { BotsPage, LearnedPage } from "./knowledge/InfoPages";
import type { HintState } from "./knowledge/shared";

export function KnowledgeWindow({ onClose }: { onClose: () => void }) {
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
  }, [overviewRefresh, overviewAttempt]);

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
  }, [profileAttempt]);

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
  }, [section]);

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
      setRulesHint({ text: "Gespeichert.", error: false });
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

  const counts: NavCounts = {
    colors: profile?.colors.length ?? overview?.brand.color_count,
    fonts: profile?.fonts.length ?? overview?.brand.font_count,
    guidelines: profile
      ? (profile.tone?.do.length ?? 0) + (profile.tone?.dont.length ?? 0)
      : undefined,
    rules: overview?.rules.count,
    documents: overview?.documents.count,
    memories: overview?.memories.length,
    bots: overview?.agents.length,
  };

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
      aria-label="Wissen & Marke"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-chrome text-fg"
    >
      <div className="relative h-[104px] w-full shrink-0" style={{ backgroundImage: bannerGradient }}>
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label="Schließen"
          title="Schließen"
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
          <h1 className="mt-3 text-2xl font-semibold">Wissen & Marke</h1>
          <p className="mt-1 text-sm text-fg-muted">
            Gilt für alle Bots · vom Team gepflegt
          </p>

          <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
            <KnowledgeNav section={section} counts={counts} onSelect={selectSection} />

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

              {section === "learned" && (
                <LearnedPage
                  overview={overview}
                  error={overviewError}
                  onRetry={() => setOverviewAttempt((value) => value + 1)}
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
