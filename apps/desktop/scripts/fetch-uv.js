// Holt uv für das Zielsystem. Damit richtet die Anwendung später den Agent ein, ohne dass jemand
// Python installieren muss. uv gibt es als fertiges Paket auf PyPI, auch für fremde Systeme.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const UV = "uv==0.11.32";
const PLATFORMS = {
  "win-x64": "x86_64-pc-windows-msvc",
  "mac-arm64": "aarch64-apple-darwin",
  "mac-x64": "x86_64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-gnu",
};
const ARCHS = { 1: "x64", 3: "arm64" };

export default function fetchUv({ electronPlatformName, arch }) {
  const system = { win32: "win", darwin: "mac", linux: "linux" }[electronPlatformName];
  const target = `${system}-${ARCHS[arch]}`;
  const file = system === "win" ? "uv.exe" : "uv";
  const folder = join(import.meta.dirname, "../vendor", target);
  if (existsSync(join(folder, file))) return;
  const download = join(folder, "download");
  execFileSync(
    "uv",
    ["pip", "install", UV, "--target", download, "--python-platform", PLATFORMS[target], "--only-binary", ":all:"],
    { stdio: "inherit" },
  );
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(download, "bin", file), join(folder, file));
  rmSync(download, { recursive: true });
}
