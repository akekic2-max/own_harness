// Ein Update tauscht die Dateien aus, aber ein offenes Fenster läuft mit den alten weiter. Darum schließt es sich
// danach und öffnet sich mit der neuen Version wieder. Von selbst käme niemand darauf, das zu tun.
import { existsSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { app } from "electron";

const CHECK_MS = 1000;

// So liegen die Dateien auf dem Gerät, siehe apps/device/harness_device/places.py: „versions/<Name>“ enthält
// eine Version, und in „current“ steht der Name der installierten. Der Wächter trägt sie dort erst ein, wenn
// die neue Version läuft.
const ownVersion = join(import.meta.dirname, "../..");
const versions = join(ownVersion, "..");
const current = join(versions, "../current");

/** Prüft jede Sekunde, ob eine andere Version installiert ist. Solange `isBusy` zutrifft, wartet der Neustart. */
export async function restartAfterUpdate(isBusy) {
  const fresh = otherInstalledVersion();
  if (fresh && !(await isBusy())) return restartWith(fresh);
  setTimeout(() => void restartAfterUpdate(isBusy), CHECK_MS);
}

/** Der Ordner der installierten Version, falls das Fenster mit einer anderen läuft. */
function otherInstalledVersion() {
  try {
    const name = readFileSync(current, "utf8").trim();
    const folder = join(versions, name);
    return name !== basename(ownVersion) && existsSync(programIn(folder)) ? folder : null;
  } catch {
    // Aus dem Projektordner gestartet fehlt die Datei. Wird sie gerade geschrieben, klappt es beim nächsten Mal.
    return null;
  }
}

/** Das Programm des Fensters liegt in jeder Version an derselben Stelle. */
const programIn = (folder) => join(folder, relative(ownVersion, process.execPath));

// Die letzten drei Angaben sind der Ordner des Fensters, der Befehl zum Öffnen und die Adresse, siehe
// apps/device/harness_device/window.py. Auf dem Mac liegt die App immer am selben Ort und findet beides selbst,
// siehe macApp.js.
function restartWith(folder) {
  const desktop = join(folder, "apps/desktop");
  const args = [...process.argv.slice(1, -3), desktop, ...process.argv.slice(-2)];
  app.relaunch(process.platform === "darwin" ? { args: [] } : { execPath: programIn(folder), args });
  app.quit();
}
