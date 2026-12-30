import { defineConfig } from "@playwright/test";
import { BACKEND_URL, WEB_PORT, WEB_URL } from "./tests/support/addresses";

/**
 * Automatische Tests der Oberfläche: Ein echter Browser bedient die fertig gebaute Oberfläche, dahinter
 * läuft der echte Agent. Nachgestellt ist nur, was sonst Geld kostet oder nach draußen geht (siehe
 * tests/support/).
 */
export default defineConfig({
  testDir: "tests",
  // Alle Tests nutzen dieselben Ports, darum läuft immer nur einer.
  workers: 1,
  // Zum Test zählt auch der Start des Agents. Auf GitHub dauert alles etwas länger als am eigenen Rechner.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: WEB_URL,
    locale: "de-DE",
    viewport: { width: 1360, height: 850 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // Die Adresse des Agents wird beim Bauen fest eingetragen, deshalb wird hier eigens gebaut.
  webServer: {
    command: `npm run build && npm run start -- -p ${WEB_PORT}`,
    url: WEB_URL,
    env: { NEXT_PUBLIC_API_URL: BACKEND_URL, NEXT_TELEMETRY_DISABLED: "1" },
    timeout: 300_000,
  },
});
