// Der Agent auf diesem Gerät: einrichten, starten, am Leben halten, beenden.
import { execFile, spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const START_LIMIT_MS = 90_000;
const RESTART_AFTER_MS = 5_000;

/**
 * source: mitgelieferter Code, uv: Pfad zu uv, folder: Arbeitsordner, port: Port des Agents.
 * env ergänzt die Umgebung des Agents.
 */
export function createAgent({ source, uv, folder, port = 8000, env = {} }) {
  const code = join(folder, "code");
  const project = join(code, "apps/api");
  const venv = join(folder, "python");
  const python = join(venv, process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
  let child = null;
  let starting = null;
  let stopped = false;

  async function answers() {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      return (await response.json()).status === "ok";
    } catch {
      return false;
    }
  }

  // Der Code wird bei jedem Start frisch kopiert. Nach einem Update der Anwendung läuft so immer der
  // passende Agent. uv lädt nur nach, was fehlt, und braucht sonst kein Internet.
  async function install() {
    await rm(code, { recursive: true, force: true });
    await cp(source, code, { recursive: true, preserveTimestamps: true });
    await run(uv, ["sync", "--frozen", "--no-dev", "--project", project], {
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, UV_PROJECT_ENVIRONMENT: venv },
    });
  }

  function launch() {
    const log = createWriteStream(join(folder, "agent.log"));
    const process_ = spawn(python, [join(code, "run_agent.py")], {
      cwd: project,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: "1", HARNESS_PORT: String(port), ...env },
    });
    process_.stdout.pipe(log, { end: false });
    process_.stderr.pipe(log, { end: false });
    process_.on("error", (error) => log.write(String(error)));
    process_.on("close", () => {
      log.end();
      child = null;
      // Stürzt der laufende Agent ab, startet er nach kurzer Pause neu.
      if (!stopped && !starting) setTimeout(() => !stopped && !child && launch(), RESTART_AFTER_MS);
    });
    child = process_;
  }

  async function startOnce() {
    if (await answers()) return;
    if (!child) {
      await mkdir(folder, { recursive: true });
      await install();
      if (stopped) return;
      launch();
    }
    const end = Date.now() + START_LIMIT_MS;
    while (child && Date.now() < end) {
      if (await answers()) return;
      await wait(300);
    }
    throw new Error(`Der Agent startet nicht. Details: ${join(folder, "agent.log")}`);
  }

  return {
    /** Fertig, sobald der Agent antwortet. Mehrfache Aufrufe sind erlaubt. */
    start() {
      starting ??= startOnce().finally(() => (starting = null));
      return starting;
    },
    running: () => child !== null,
    async stop() {
      stopped = true;
      const current = child;
      if (!current) return;
      const closed = new Promise((resolve) => current.once("close", resolve));
      current.stdin.end();
      await closed;
    },
  };
}
