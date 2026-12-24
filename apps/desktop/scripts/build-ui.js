// Baut die Oberfläche aus apps/web als kleines, eigenständiges Programm und legt es unter ui/ ab.
import { execSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";

const desktop = join(import.meta.dirname, "..");
const web = join(desktop, "../web");
const ui = join(desktop, "ui");

execSync("npm run build", {
  cwd: web,
  stdio: "inherit",
  env: { ...process.env, DESKTOP_BUILD: "1" },
});
rmSync(ui, { recursive: true, force: true });
cpSync(join(web, ".next/standalone"), ui, { recursive: true });
cpSync(join(web, ".next/static"), join(ui, ".next/static"), { recursive: true });
