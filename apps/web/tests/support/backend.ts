import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BACKEND_PORT, BACKEND_URL, MODEL_URL, WEB_URL } from "./addresses";
import { startPython, type Program } from "./process";

/** Der Schlüssel, den das nachgestellte KI-Modell annimmt. */
export const MODEL_KEY = "test-schluessel";

/**
 * Startet den echten Agent mit einem leeren Datenordner, der danach gelöscht wird. So beginnt jeder Test
 * gleich, und echte Bots und Chats bleiben unberührt.
 */
export async function startBackend(options: { hasModelKey: boolean }): Promise<Program> {
  const dataFolder = await mkdtemp(path.join(tmpdir(), "harness-test-"));
  const removeData = () => rm(dataFolder, { recursive: true, force: true });
  try {
    const program = await startPython(["harness-api"], `${BACKEND_URL}/api/health`, {
      HARNESS_DATA_DIR: dataFolder,
      HARNESS_HOST: "127.0.0.1",
      HARNESS_PORT: String(BACKEND_PORT),
      HARNESS_WEB_ORIGIN: WEB_URL,
      HARNESS_CATALOG_FILE: path.join(__dirname, "catalog.json"),
      HARNESS_ACCESS_CODE: "",
      HARNESS_ADMIN_NAME: "Test",
      // Tägliche Läufe würden zu ihrer Uhrzeit mitten in einen Test platzen.
      HARNESS_ROUTINES: "off",
      OPENCODE_BASE_URL: MODEL_URL,
      OPENCODE_API_KEY: options.hasModelKey ? MODEL_KEY : "",
      AGENT_MODEL: "test-modell",
      HARNESS_BUILDER_MODEL: "test-modell",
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
