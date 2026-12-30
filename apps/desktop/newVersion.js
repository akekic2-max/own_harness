// Ein Update tauscht die Dateien aus, aber ein offenes Fenster läuft mit den alten weiter. Darum schließt es sich
// danach und öffnet sich mit der neuen Version wieder. Von selbst käme niemand darauf, das zu tun.
import { existsSync, readFileSync, watchFile } from "node:fs";
import { basename, join, relative } from "node:path";
import { app } from "electron";

const CHECK_MS = 1000;

// So liegen die Dateien auf dem Gerät, siehe apps/device/harness_device/places.py: „versions/<Name>“ enthält
// eine Version, und in „current“ steht der Name der installierten. Der Wächter trägt sie dort erst ein, wenn
// die neue Version läuft.
const ownVersion = join(import.meta.dirname, "../..");
const versions = join(ownVersion, "..");
const current = join(versions, "../current");

/**
 * Startet das Fenster neu, sobald eine andere Version installiert ist. Es prüft das auch gleich beim Start, denn
 * „watchFile“ meldet nur, was sich danach ändert.
 */
export function restartAfterUpdate() {
  watchFile(current, { interval: CHECK_MS }, switchToInstalled);
  switchToInstalled();
}

function switchToInstalled() {
  // Aus dem Projektordner gestartet gibt es keine installierte Version.
  if (!existsSync(current)) return;
  const name = readFileSync(current, "utf8").trim();
  const program = join(versions, name, relative(ownVersion, process.execPath));
  if (name === basename(ownVersion) || !existsSync(program)) return;
  // Die letzten drei Angaben sind der Ordner des Fensters, der Befehl zum Öffnen und die Adresse, siehe
  // apps/device/harness_device/window.py.
  const desktop = join(versions, name, "apps/desktop");
  app.relaunch({ execPath: program, args: [...process.argv.slice(1, -3), desktop, ...process.argv.slice(-2)] });
  app.quit();
}
