// Die Seite, auf die ein Einladungslink führt. Wer sie öffnet, hat noch kein Tailscale und käme nicht auf den
// Server der Firma. Darum liegt sie im offenen Internet. Was in der Einladung steht, bleibt hinter „#“ und
// verlässt den Browser nie.
import { commandFor, readInvitation } from "./invitation.js";
import { texts } from "./texts.js";

const SYSTEMS = { windows: "Windows", mac: "Mac", linux: "Linux" };

/** Welches System gleich gewählt ist. Umschalten kann man immer. */
function ownSystem() {
  if (/Mac/.test(navigator.userAgent)) return "mac";
  return /Linux/.test(navigator.userAgent) ? "linux" : "windows";
}

const byId = (id) => document.getElementById(id);

/** Füllt beide Schritte: den Link zu Tailscale und den Befehl für das gewählte System. */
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

/** Setzt alle Texte ein und zeigt die Schritte oder, bei einem kaputten Link, den Hinweis darauf. */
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
