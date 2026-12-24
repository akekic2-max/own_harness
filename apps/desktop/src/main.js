// Die Desktop-Anwendung: ein Fenster für die Oberfläche und, wenn gewünscht, der Agent im Hintergrund.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray, utilityProcess } from "electron";
import { createAgent } from "./agent.js";

// Fester Port, weil Einstellungen und App-Anmeldungen an dieser Adresse hängen. Der Agent erlaubt sie
// in apps/api/harness_api/config.py (DESKTOP_ORIGIN).
const PORT = 47820;
const ORIGIN = `http://localhost:${PORT}`;
const ICON = join(import.meta.dirname, "../assets/icon.png");
const HIDDEN = "--hidden";

const root = join(import.meta.dirname, "..");
const resources = app.isPackaged ? process.resourcesPath : root;
const agentFolder = join(app.getPath("userData"), "agent");
// Mit „npm start“ fehlen Agent und uv in resources. Dann nutzt die Anwendung den Agent, der schon läuft.
const agent = createAgent({
  source: join(resources, "agent"),
  uv: join(resources, "uv", process.platform === "win32" ? "uv.exe" : "uv"),
  folder: agentFolder,
});

let window = null;
let tray = null;
let quitting = false;

// Die Oberfläche ist ein kleiner Webserver, den nur dieses Gerät erreicht.
function startInterface() {
  return new Promise((resolve, reject) => {
    const server = utilityProcess.fork(join(resources, "ui/server.js"), [], {
      stdio: "pipe",
      env: { ...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1", NODE_ENV: "production" },
    });
    let output = "";
    server.stderr.on("data", (chunk) => (output += chunk));
    server.stdout.on("data", (chunk) => String(chunk).includes("Ready") && resolve());
    server.once("exit", () => reject(new Error(output || "Die Oberfläche startet nicht.")));
  });
}

function openOutside(url) {
  if (/^https?:/.test(url)) void shell.openExternal(url);
}

function createWindow(visible) {
  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 800,
    minHeight: 560,
    show: visible,
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: { preload: join(import.meta.dirname, "preload.cjs") },
  });
  // Links und Anmeldungen öffnen sich im normalen Browser. Im Fenster bleibt nur die Oberfläche.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin === ORIGIN) return;
    event.preventDefault();
    openOutside(url);
  });
  // Läuft der Agent hier, arbeitet er nach dem Schließen des Fensters weiter.
  window.on("close", (event) => {
    if (quitting || !agent.running()) return;
    event.preventDefault();
    window.hide();
  });
  window.on("closed", () => (window = null));
  void window.loadURL(ORIGIN);
}

function showWindow() {
  if (!window) return createWindow(true);
  window.show();
  window.focus();
}

function createTray() {
  const german = app.getLocale().startsWith("de");
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 }));
  tray.setToolTip(app.getName());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: german ? "Öffnen" : "Open", click: showWindow },
      { label: german ? "Beenden" : "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", showWindow);
}

// Beim ersten Einrichten startet die Anwendung ab dann mit dem Gerät, damit der Agent immer läuft.
// Wer das später in den Systemeinstellungen abschaltet, behält seine Wahl.
async function startAgent() {
  const first = !existsSync(agentFolder);
  await agent.start();
  if (first && agent.running()) app.setLoginItemSettings({ openAtLogin: true, args: [HIDDEN] });
}

async function start() {
  await app.whenReady();
  try {
    await startInterface();
  } catch (error) {
    dialog.showErrorBox(app.getName(), error.message);
    app.exit(1);
    return;
  }
  ipcMain.handle("start-agent", startAgent);
  createTray();
  const hidden = process.argv.includes(HIDDEN) || app.getLoginItemSettings().wasOpenedAtLogin;
  createWindow(!hidden);
}

app.on("second-instance", showWindow);
app.on("activate", showWindow);
app.on("window-all-closed", () => app.quit());
// Erst den Agent sauber beenden, dann die Anwendung.
app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  void agent.stop().finally(() => app.quit());
});

if (app.requestSingleInstanceLock()) void start();
else app.exit();
