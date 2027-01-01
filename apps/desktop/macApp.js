// Start der Mac-App. Am Mac öffnet man die App selbst und nicht über einen Befehl. Darum sucht sie sich hier, was
// sie unter Windows und Linux mitbekommt. apps/device/harness_device/mac_app.py legt diese Datei in die App.
// Das Fenster kommt aus der installierten Version, so bleibt die App bei fast jedem Update unverändert.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app } from "electron";

const home = join(homedir(), ".marketing-harness-app");
const version = readFileSync(join(home, "current"), "utf8").trim();
const settings = readFileSync(join(home, "settings.env"), "utf8");
// settings.env schreibt apps/device/harness_device/settings.py bei jeder Installation, der Port steht immer darin.
// Die Adresse eines Servers steht nur da, wenn die Bots dort laufen und nicht auf diesem Mac.
const [, port] = /^HARNESS_WEB_PORT=(\d+)/m.exec(settings);
const server = /^HARNESS_SERVER_APP=(\S+)/m.exec(settings)?.[1];

// Hier merkt sich das Fenster seine Größe und mit welchem Agent es verbunden ist.
app.setPath("userData", join(home, "window"));

// Ist die Harness beendet, startet sie wieder. Läuft sie schon, tut der Befehl nichts. Das Fenster wartet auf sie.
if (!server) {
  const start = spawn(join(home, "harness"), ["start"], { detached: true, stdio: "ignore" });
  start.on("error", (error) => console.error(error));
  start.unref();
}

// main.js liest diese zwei Angaben am Ende. Den Befehl hinter dem Symbol braucht nur Windows.
process.argv.push("", server ?? `http://localhost:${port}`);
await import(pathToFileURL(join(home, "versions", version, "apps/desktop/main.js")).href);
