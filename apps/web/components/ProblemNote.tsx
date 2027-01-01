"use client";

import type { AgentError } from "@/lib/api";
import { useT } from "@/lib/i18n";

/** Sagt, was bei Tailscale noch fehlt, und führt auf Wunsch direkt dorthin. */
export function ProblemNote({ problem }: { problem: AgentError }) {
  const { t } = useT();
  return (
    <p role="alert" className="text-sm text-danger">
      {problem.message}{" "}
      {problem.link && (
        <a href={problem.link} target="_blank" rel="noreferrer" className="font-semibold underline">
          {t("onboarding.phone.openTailscale")}
        </a>
      )}
    </p>
  );
}
