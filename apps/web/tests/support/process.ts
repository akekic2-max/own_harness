import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";

const API_FOLDER = path.resolve(__dirname, "../../../api");
const START_TIMEOUT_MS = 60_000;

/** Ein laufendes Programm mit allem, was es bisher ausgegeben hat. */
export type Program = { log: () => string; stop: () => Promise<void> };

// Solange ein Programm noch startet, lehnt der Rechner die Verbindung ab. Das zählt als „nein“.
const answers = (url: string) =>
  fetch(url).then(
    (response) => response.ok,
    () => false,
  );

/** Startet ein Python-Programm mit den Paketen des Agents und wartet, bis es unter `url` antwortet. */
export async function startPython(
  args: string[],
  url: string,
  env: Record<string, string> = {},
): Promise<Program> {
  // Antwortet dort schon etwas, würde der Test ein fremdes Programm bedienen.
  if (await answers(url)) throw new Error(`Unter ${url} läuft schon ein Programm.`);

  let log = "";
  const child = spawn("uv", ["run", "--locked", ...args], {
    cwd: API_FOLDER,
    env: { ...process.env, ...env },
  });
  child.stdout.on("data", (data) => (log += data));
  child.stderr.on("data", (data) => (log += data));
  child.on("error", (error) => (log += error.message));
  const closed = once(child, "close").catch(() => {});
  let running = true;
  void closed.then(() => (running = false));

  const stop = async () => {
    child.kill();
    await closed;
  };

  // Bricht der Start ab, soll sein Protokoll im Fehler stehen, statt dass nur die Zeit abläuft.
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (!(await answers(url))) {
    if (!running || Date.now() > deadline) {
      await stop();
      throw new Error(`${args.join(" ")} ist nicht gestartet:\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { log: () => log, stop };
}
