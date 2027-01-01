// Die Seite, auf die ein Einladungslink führt. Wer sie öffnet, hat noch kein Tailscale und käme nicht auf den
// Server der Firma. Darum liegt sie im offenen Internet. Was in der Einladung steht, bleibt hinter „#“ und
// verlässt den Browser nie. Den Link baut apps/api/harness_api/invitations.py.
import { texts } from "./texts.js";

const SCRIPTS = "https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps";

// Jeder kann einen Link zu dieser Seite bauen, und was darin steht, landet in einem Befehl. Darum gilt nur, was
// genau so aussieht wie erwartet. Der Server muss ein Gerät in einem Tailscale-Netz sein.
const EXPECTED = {
  server: /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d{1,5})?$/,
  code: /^inv_[A-Za-z0-9_-]{20,80}$/,
  tailscale: /^https:\/\/login\.tailscale\.com\/[A-Za-z0-9_/-]+$/,
};

/** Liest die Einladung aus der Adresse. „null“, wenn etwas fehlt oder anders aussieht als erwartet. */
export function readInvitation(hash) {
  const parts = new URLSearchParams(hash.slice(1));
  const [server, code, tailscale] = ["server", "code", "tailscale"].map((name) => parts.get(name));
  const valid =
    EXPECTED.server.test(server ?? "") &&
    EXPECTED.code.test(code ?? "") &&
    (tailscale === null || EXPECTED.tailscale.test(tailscale));
  return valid ? { server, code, tailscale } : null;
}

/** Der Befehl, der die App installiert und mit der Einladung öffnet. */
export function commandFor(system, { server, code }) {
  const link = `${server}/#einladung=${code}`;
  return system === "windows"
    ? `$env:HARNESS_INVITATION='${link}'; irm ${SCRIPTS}/install-device.ps1 | iex`
    : `curl -fsSL ${SCRIPTS}/install-device.sh | HARNESS_INVITATION='${link}' sh`;
}

const SYSTEMS = { windows: "Windows", mac: "Mac", linux: "Linux" };

function ownSystem() {
  if (/Mac/.test(navigator.userAgent)) return "mac";
  return /Linux/.test(navigator.userAgent) ? "linux" : "windows";
}

const byId = (id) => document.getElementById(id);

function showSteps(invitation, text) {
  byId("share").hidden = byId("share-hint").hidden = !invitation.tailscale;
  if (invitation.tailscale) byId("share").href = invitation.tailscale;

  const buttons = Object.entries(SYSTEMS).map(([system, name]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    button.addEventListener("click", () => choose(system));
    return { system, button };
  });
  byId("systems").append(...buttons.map(({ button }) => button));

  function choose(chosen) {
    for (const { system, button } of buttons) button.setAttribute("aria-pressed", String(system === chosen));
    byId("how").textContent = text[chosen];
    byId("command").textContent = commandFor(chosen, invitation);
    byId("copy").textContent = text.copy;
  }
  choose(ownSystem());

  byId("copy").addEventListener("click", async () => {
    await navigator.clipboard.writeText(byId("command").textContent);
    byId("copy").textContent = text.copied;
  });
}

function show() {
  const language = navigator.language.startsWith("de") ? "de" : "en";
  const text = texts[language];
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll("[data-text]")) {
    element.textContent = text[element.dataset.text];
  }
  const invitation = readInvitation(location.hash);
  if (invitation) showSteps(invitation, text);
  byId(invitation ? "invitation" : "broken").hidden = false;
}

// Ändert sich nur der Teil hinter „#“, lädt der Browser die Seite nicht neu.
window.addEventListener("hashchange", () => location.reload());
show();
