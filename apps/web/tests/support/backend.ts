import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BACKEND_PORT, MODEL_URL, OPENAI_URL, TAILNET_URL, WEB_URL } from "./addresses";
import { MODEL_KEY, MODEL_NAME } from "./fakeModel";
import { startPython, type Program } from "./process";

/**
 * Startet den echten Agent mit einem leeren Datenordner, der danach gelöscht wird. So beginnt jeder Test
 * gleich, und echte Bots und Chats bleiben unberührt.
 */
export async function startBackend(options: {
  hasModelKey: boolean;
  hasName: boolean;
  accessCode: string;
  env: Record<string, string>;
  port?: number;
}): Promise<Program> {
  const port = options.port ?? BACKEND_PORT;
  const dataFolder = await mkdtemp(path.join(tmpdir(), "harness-test-"));
  const removeData = () => rm(dataFolder, { recursive: true, force: true });
  try {
    const program = await startPython(["harness-api"], `http://localhost:${port}/api/health`, {
      HARNESS_DATA_DIR: dataFolder,
      HARNESS_HOST: "127.0.0.1",
      HARNESS_PORT: String(port),
      HARNESS_WEB_ORIGIN: WEB_URL,
      HARNESS_CATALOG_FILE: path.join(__dirname, "catalog.json"),
      // Fest vorgegeben, damit eigene Einstellungen auf dem Rechner die Tests nicht verändern.
      HARNESS_TEAM_FILE: "team.toml",
      HARNESS_TEMPLATES_DIR: "agents",
      HARNESS_ACCESS_CODE: options.accessCode,
      HARNESS_PHONE_URL: options.accessCode && TAILNET_URL,
      HARNESS_ADMIN_NAME: options.hasName ? "Test" : "",
      // Tägliche Läufe würden zu ihrer Uhrzeit mitten in einen Test platzen.
      HARNESS_ROUTINES: "off",
      OPENCODE_BASE_URL: MODEL_URL,
      OPENCODE_API_KEY: options.hasModelKey ? MODEL_KEY : "",
      HARNESS_OPENAI_URL: `${OPENAI_URL}/v1`,
      HARNESS_OPENAI_AUTH_URL: OPENAI_URL,
      AGENT_MODEL: MODEL_NAME,
      HARNESS_BUILDER_MODEL: MODEL_NAME,
      ...options.env,
    });
    return {
      log: program.log,
      stop: async () => {
        await program.stop();
        await removeData();
      },
    };
  } catch (error) {
    await removeData();
    throw error;
  }
}
