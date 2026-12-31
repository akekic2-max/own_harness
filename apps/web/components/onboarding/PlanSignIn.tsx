"use client";

import { useRef, useState } from "react";
import { api, type Provider } from "@/lib/api";
import { signIn } from "@/lib/appLogin";
import { useT } from "@/lib/i18n";

const CLAUDE_GUIDE = "https://code.claude.com/docs/en/setup";

type Props = { provider: Provider; onChanged: (provider: Provider) => void };

/** Meldet ein Abo an. Bei ChatGPT geht das hier im Browser, bei Claude nur in Claude Code selbst. */
export function PlanSignIn(props: Props) {
  return props.provider.key === "chatgpt" ? <ChatGptSignIn {...props} /> : <ClaudeSignIn {...props} />;
}

/** Was mit dem Abo passiert, steht über dem Knopf: Mit dem Klick stimmt die Person dem zu. */
function ChatGptSignIn({ onChanged }: Props) {
  const { t } = useT();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Wer das Fenster schließt, darf es gleich noch einmal versuchen. Dann zählt nur der letzte Versuch.
  const latest = useRef(0);

  async function start() {
    const attempt = ++latest.current;
    setWaiting(true);
    setError(null);
    let problem: string | null = null;
    try {
      const done = await signIn(api.startChatGptLogin, async (result) =>
        onChanged(await api.completeChatGptLogin(result)),
      );
      if (!done) problem = t("onboarding.plan.unfinished");
    } catch (failure) {
      problem = (failure as Error).message;
    }
    if (attempt !== latest.current) return;
    setError(problem);
    setWaiting(false);
  }

  return (
    <div className="w-full space-y-3">
      <button type="button" className="btn-primary" onClick={() => void start()}>
        {t("onboarding.plan.chatgpt")}
      </button>
      {waiting && <p className="text-sm text-fg-muted">{t("onboarding.plan.waiting")}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}

/** Zugangsdaten von Claude liest die Harness nie. Darum erklärt sie nur, was zu tun ist. */
function ClaudeSignIn({ provider, onChanged }: Props) {
  const { t } = useT();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setError(null);
    try {
      const current = (await api.providers(true)).find((entry) => entry.key === provider.key);
      if (current) onChanged(current);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className="btn-primary" disabled={checking} onClick={() => void check()}>
          {t(checking ? "common.settings.providers.checking" : "common.settings.providers.refresh")}
        </button>
        {provider.status === "missing" && (
          <a
            href={CLAUDE_GUIDE}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-accent hover:underline"
          >
            {t("onboarding.plan.claudeGuide")}
          </a>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
