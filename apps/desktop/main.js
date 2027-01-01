// Das Fenster der App. Es zeigt nur die Oberfläche, die im Hintergrund schon läuft. Der Browser kann
// seinen Balken oben nicht weglassen, deshalb hat die App ein eigenes Fenster ohne Balken.
import { join } from "node:path";
import { app, BrowserWindow, ipcMain, Menu, shell } from "electron";
import { restartAfterUpdate } from "./newVersion.js";

const LOGIN_WINDOW = "app-login"; // So heißt das Anmeldefenster in apps/web/lib/appLogin.ts.
const RETRY_MS = 2000;

// apps/device/harness_device/window.py startet das Fenster und gibt beides mit: den Befehl
// hinter dem Symbol im Startmenü und die Adresse der Oberfläche. Auf dem Mac macht das macApp.js.
const openCommand = process.argv.at(-2);
let address = process.argv.at(-1);
const { protocol } = new URL(address);
// Nur ein Server ist über https erreichbar. Dann läuft auf diesem Gerät kein Agent, siehe server_app.py.
const isOnServer = protocol === "https:";
// Nur Windows liest „.ico“. Auf dem Mac kommt das Symbol aus der App selbst.
const icon = join(
  import.meta.dirname,
  process.platform === "win32" ? "../device/harness_device/icon.ico" : "../web/app/icon.png",
);

let window = null;

function createWindow() {
  window = new BrowserWindow({
    // Unter diesem Namen merkt sich Electron Größe und Platz des Fensters.
    name: "main",
    windowStatePersistence: true,
    width: 1280,
    height: 860,
    minWidth: 480,
    minHeight: 480,
    icon,
    backgroundColor: "#161617",
    // Der Balken fällt weg. Die drei Fensterknöpfe zeichnet windowButtons.cjs neben die Tabs. Der Griff
    // zum Verschieben steht in globals.css. Der Mac behält seine eigenen Knöpfe, sie liegen links über dem Logo.
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 18, y: 14 },
    webPreferences: { preload: join(import.meta.dirname, "windowButtons.cjs") },
  });
  // Heftet man das offene Fenster an die Taskleiste, startet es später die Harness und nicht nur
  // ein leeres Fenster.
  if (process.platform === "win32") {
    window.setAppDetails({
      appId: "marketing-harness",
      appIconPath: icon,
      relaunchCommand: openCommand,
      relaunchDisplayName: app.getName(),
    });
  }
  window.on("closed", () => (window = null));
  keepLinksOutside(window.webContents);
  addContextMenu(window.webContents);
  showMaximized(window);
  retryUntilLoaded(window.webContents);
  void window.loadURL(address).catch(() => {});
}

function openOutside(url) {
  if (/^(https?|mailto):/.test(url)) void shell.openExternal(url);
}

// Links und Anmeldungen gehören in den normalen Browser: Dort ist man oft schon angemeldet, und
// Google erlaubt die Anmeldung nur dort.
function keepLinksOutside(contents) {
  contents.setWindowOpenHandler(({ url, frameName }) => {
    // Das Anmeldefenster geht leer auf und bekommt seine Adresse erst danach. Es bleibt unsichtbar.
    if (frameName === LOGIN_WINDOW) {
      return { action: "allow", overrideBrowserWindowOptions: { show: false } };
    }
    openOutside(url);
    return { action: "deny" };
  });
  contents.on("did-create-window", (login) => {
    login.webContents.on("will-navigate", (event) => {
      event.preventDefault();
      openOutside(event.url);
    });
  });
  contents.on("will-navigate", (event) => {
    if (new URL(event.url).origin === new URL(address).origin) return;
    event.preventDefault();
    openOutside(event.url);
  });
}

// Electron bringt kein Menü für die rechte Maustaste mit.
function addContextMenu(contents) {
  contents.on("context-menu", (_event, { isEditable, selectionText }) => {
    const roles = isEditable ? ["cut", "copy", "paste"] : selectionText ? ["copy"] : [];
    if (roles.length) Menu.buildFromTemplate(roles.map((role) => ({ role }))).popup();
  });
}

// Der mittlere Fensterknopf zeigt, ob das Fenster gerade den ganzen Bildschirm füllt. Eine neu geladene Seite
// weiß das noch nicht.
function showMaximized(target) {
  const send = () => target.webContents.send("maximized", target.isMaximized());
  target.on("maximize", send);
  target.on("unmaximize", send);
  target.webContents.on("dom-ready", send);
}

// Das tun die drei Fensterknöpfe.
const windowActions = {
  minimize: () => window.minimize(),
  maximize: () => (window.isMaximized() ? window.unmaximize() : window.maximize()),
  close: () => window.close(),
};
ipcMain.on("window-button", (_event, action) => windowActions[action]());

// Antwortet die Oberfläche nicht, steht das im Fenster. Sobald sie da ist, erscheint sie von selbst.
// Startet nur die Oberfläche eines Servers neu, antwortet Tailscale an ihrer Stelle mit einem Fehler ab 500.
function retryUntilLoaded(contents) {
  const showOffline = () => {
    void contents.loadFile(join(import.meta.dirname, "offline.html"), { hash: isOnServer ? "server" : "" });
    setTimeout(() => {
      if (!contents.isDestroyed()) void contents.loadURL(address).catch(() => {});
    }, RETRY_MS);
  };
  contents.on("did-navigate", (_event, _url, status) => status >= 500 && showOffline());
  contents.on("did-fail-load", (_event, code, _text, failedUrl, isMainFrame) => {
    const cancelled = code === -3;
    // Fehlt nach mehreren Updates auch die Hinweisseite, gibt es nichts mehr zu zeigen.
    if (!isMainFrame || cancelled || failedUrl.startsWith("file:")) return;
    showOffline();
  });
}

// Ein zweiter Klick auf das Symbol holt das offene Fenster nach vorn. Der Mac meldet ihn als „activate“.
function showWindow() {
  if (window?.isMinimized()) window.restore();
  window?.focus();
}

// Trifft im Fenster gerade eine Antwort ein? Das vermerkt apps/web/lib/answering.ts. Ohne Fenster oder nach
// einem Absturz der Seite gibt es keine.
async function isAnswering() {
  const script = 'document.documentElement.hasAttribute("data-answering")';
  return (await window?.webContents.executeJavaScript(script).catch(() => false)) ?? false;
}

// Ein neuer Einladungslink kommt an, während das Fenster mit dem alten offen ist. Ändert sich nur der Teil hinter
// „#“, lädt die Seite nicht von selbst neu. Aus process.argv startet das Fenster nach einem Update wieder.
async function openAddress(next) {
  if (next === address || !window) return;
  const page = (url) => url.split("#")[0];
  const staysOnPage = page(window.webContents.getURL()) === page(next);
  address = process.argv[process.argv.length - 1] = next;
  await window.webContents.loadURL(address).catch(() => {});
  // Nur dann: Eine frisch geladene Seite löst die Einladung schon ein, und die gilt nur einmal.
  if (staysOnPage) window.webContents.reload();
}

app.on("second-instance", (_event, _argv, _folder, given) => {
  showWindow();
  void openAddress(given.address);
});
app.on("activate", showWindow);
app.on("window-all-closed", () => app.quit());
if (app.requestSingleInstanceLock({ address })) {
  void app.whenReady().then(createWindow);
  void restartAfterUpdate(isAnswering);
} else app.quit();
