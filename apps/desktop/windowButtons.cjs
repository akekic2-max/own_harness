// Die drei Knöpfe oben rechts: minimieren, vergrößern, schließen. Die von Windows sind immer 46 Pixel breit
// und füllen beim Drüberfahren die ganze Leiste. Darum zeichnet die App eigene, kleine. Electron lädt diese
// Datei vor jeder Seite. So sind sie auch da, wenn die Oberfläche nicht antwortet. Auf dem Mac bleiben die
// gewohnten Knöpfe oben links, dort hält die Oberfläche nur den Platz für sie frei.
const { ipcRenderer, webFrame } = require("electron");

// Die ersten beiden Werte sagen der Oberfläche, wie viel Platz sie oben frei lässt, siehe globals.css.
// Die Breite ist die Summe aus drei Knöpfen, zwei Lücken und dem Rand rechts. Das Grau ist auf hellem und
// dunklem Grund lesbar, auch über der Bildansicht.
const STYLE = `
  html:root { --titlebar-height: 36px; --window-buttons: 100px; }
  #window-buttons { position: fixed; top: 4px; right: 8px; z-index: 2147483647; display: flex; gap: 4px; }
  #window-buttons button { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0;
    border-radius: 8px; background: none; color: #8a8a8e; app-region: no-drag; }
  #window-buttons button:hover { background: rgb(138 138 142 / 0.22); }
  #window-buttons button:last-child:hover { background: #c42b1c; color: #fff; }
  #window-buttons svg { width: 10px; height: 10px; fill: none; stroke: currentColor; }
`;

// Auf dem Mac zählen nur die Maße. Sie passen zu „trafficLightPosition“ in main.js.
const MAC = process.platform === "darwin";
const MAC_STYLE = "html:root { --titlebar-height: 36px; --mac-buttons-width: 72px; --mac-buttons-height: 24px; }";

// Was die Knöpfe tun, wie sie aussehen und wie sie heißen. Der mittlere wechselt sein Symbol.
const MAXIMIZE = "M.5.5h9v9h-9z";
const RESTORE = "M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2";
const BUTTONS = [
  { action: "minimize", icon: "M0 5.5h10", de: "Minimieren", en: "Minimize" },
  { action: "maximize", icon: MAXIMIZE, de: "Fenstergröße ändern", en: "Resize window" },
  { action: "close", icon: "M.5.5l9 9M9.5.5l-9 9", de: "Schließen", en: "Close" },
];

webFrame.insertCSS(MAC ? MAC_STYLE : STYLE);

// Die Leiste hängt neben „body“, damit die Oberfläche sie beim Neuzeichnen nicht entfernt. An „data-app-window“
// erkennt die Oberfläche das eigene Fenster.
window.addEventListener("DOMContentLoaded", () => {
  document.documentElement.toggleAttribute("data-app-window", true);
  if (!MAC) document.documentElement.append(createBar());
});

function createBar() {
  const bar = document.createElement("div");
  bar.id = "window-buttons";
  bar.append(...BUTTONS.map(createButton));
  const maximizeIcon = bar.querySelector("[data-action=maximize] path");
  ipcRenderer.on("maximized", (_event, maximized) => maximizeIcon.setAttribute("d", maximized ? RESTORE : MAXIMIZE));
  return bar;
}

// Wie bei Windows erreicht die Tab-Taste die Knöpfe nicht. Dafür gibt es Tasten wie Alt+F4.
function createButton({ action, icon, de, en }) {
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1;
  button.dataset.action = action;
  button.title = document.documentElement.lang === "en" ? en : de;
  button.innerHTML = `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${icon}"/></svg>`;
  button.addEventListener("click", () => ipcRenderer.send("window-button", action));
  return button;
}
