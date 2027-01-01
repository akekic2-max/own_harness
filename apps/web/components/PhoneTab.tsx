"use client";

import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { api, type AgentError, type PhoneAccess } from "@/lib/api";
import { connectTo } from "@/lib/connect";
import { connection, isOpenedRemotely, phoneLink, saveConnection } from "@/lib/connection";
import { useT } from "@/lib/i18n";
import { settingsHeading } from "./ui";

/** Am Computer der QR-Code fürs Handy. Auf dem Handy selbst steht, wie die App auf den Home-Bildschirm kommt. */
export function PhoneTab() {
  const { t } = useT();
  return (
    <div className="space-y-4">
      <h3 className={settingsHeading}>{t("onboarding.phone.tab")}</h3>
      {isOpenedRemotely() ? <Install /> : <Connect />}
    </div>
  );
}

// Auf dem iPhone hat die App auf dem Home-Bildschirm einen eigenen Speicher. Sie fragt deshalb noch einmal nach
// dem Zugangscode, und den kann man hier mitnehmen.
function Install() {
  const { t } = useT();
  return (
    <>
      <p className="text-sm text-fg-muted">{t("onboarding.phone.install")}</p>
      <CopyButton text={connection().code} label={t("onboarding.phone.copyCode")} />
    </>
  );
}

// Auf einem Server gilt der neue Code auch für diesen Computer, sonst wäre er gleich mit ausgesperrt.
async function renewCode(): Promise<PhoneAccess> {
  const access = await api.newPhoneCode();
  const now = connection();
  if (now.code && access.code) {
    // Der alte Code ist schon ungültig. Der neue muss bleiben, auch wenn die Verbindung gleich danach abreißt.
    saveConnection({ ...now, code: access.code });
    await connectTo(now.url, access.code);
  }
  return access;
}

/** Schaltet die Adresse fürs Handy ein und zeigt sie als QR-Code. */
function Connect() {
  const { t } = useT();
  const [access, setAccess] = useState<PhoneAccess | null>(null);
  const [problem, setProblem] = useState<AgentError | null>(null);
  const [busy, setBusy] = useState(true);

  // Jeder Weg hierher endet gleich: mit dem neuen Stand oder mit dem Grund, warum es nicht geht.
  async function run(request: () => Promise<PhoneAccess>) {
    setBusy(true);
    setProblem(null);
    try {
      setAccess(await request());
    } catch (failure) {
      setProblem(failure as AgentError);
    }
    setBusy(false);
  }

  useEffect(() => void run(api.phone), []);

  // Auf einem Server meldet sich das Handy mit demselben Zugangscode an wie dieser Computer.
  const code = connection().code || (access?.code ?? "");
  return (
    <>
      <p className="text-sm text-fg-muted">{t("onboarding.phone.text")}</p>
      {access?.url ? (
        <QrCode url={access.url} code={code} />
      ) : (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void run(api.connectPhone)}>
          {t(busy ? "onboarding.connect.busy" : "onboarding.phone.connect")}
        </button>
      )}
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem.message}{" "}
          {problem.link && (
            <a href={problem.link} target="_blank" rel="noreferrer" className="font-semibold underline">
              {t("onboarding.phone.openTailscale")}
            </a>
          )}
        </p>
      )}
      {access?.url && (
        <div>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={() => void run(renewCode)}
          >
            {t("onboarding.phone.newCode")}
          </button>
          <p className="mt-1.5 text-sm text-fg-muted">{t("onboarding.phone.newCodeHint")}</p>
        </div>
      )}
    </>
  );
}

/** Der QR-Code und darunter dasselbe zum Abschreiben, falls die Kamera streikt. */
function QrCode({ url, code }: { url: string; code: string }) {
  const { t } = useT();
  const link = phoneLink(url, code);
  return (
    <div className="flex flex-wrap items-center gap-5 rounded-2xl surface p-5">
      {/* Immer schwarz auf weiß, sonst lesen ihn manche Kameras nicht. */}
      <div
        role="img"
        aria-label={t("onboarding.phone.qr")}
        className="h-44 w-44 shrink-0 overflow-hidden rounded-xl bg-white"
        dangerouslySetInnerHTML={{ __html: renderSVG(link, { border: 3 }) }}
      />
      <div className="min-w-0 flex-1 basis-52 space-y-3">
        <p className="text-sm">{t("onboarding.phone.scan")}</p>
        <p className="text-sm break-all text-fg-muted">{url}</p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={link} label={t("onboarding.phone.copyLink")} />
          <CopyButton text={code} label={t("onboarding.phone.copyCode")} />
        </div>
      </div>
    </div>
  );
}

/** Kopiert etwas und zeigt kurz, dass es geklappt hat. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? t("chat.copied") : label}
    </button>
  );
}
