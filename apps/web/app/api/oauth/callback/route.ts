import { putResult } from "@/lib/oauthInbox";

/**
 * Diese Seite steht nur kurz im Anmeldefenster und schließt es dann von selbst. Die Sprache der
 * Oberfläche ist hier nicht bekannt, deshalb steht der Hinweis in beiden Sprachen.
 */
const PAGE = `<!doctype html><html lang="de"><meta charset="utf-8"><title>Marketing Harness</title>
<body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
<p>Du kannst dieses Fenster schließen. / You can close this window.</p>
<script>setTimeout(() => window.close(), 500)</script></body></html>`;

/** The app sends the login window here once the person has signed in or cancelled. */
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const state = params.get("state");
  const client_id = params.get("client_id") ?? undefined;
  if (state) putResult({ state, code: params.get("code") ?? "", client_id });
  return new Response(PAGE, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}
