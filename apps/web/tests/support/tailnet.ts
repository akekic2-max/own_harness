import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createServer, type Server } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { rootCertificates } from "node:tls";
import { BACKEND_URL, TAILNET_PORT, WEB_URL } from "./addresses";

/**
 * Nachgestelltes Tailscale-Netz. Wie „tailscale serve“ nimmt es https-Anfragen an, reicht sie an das weiter,
 * was der Agent eingerichtet hat, und vermerkt, woher sie kommen.
 */
export class Tailnet {
  private readonly folder = mkdtempSync(path.join(tmpdir(), "tailnet-"));
  private readonly file = path.join(this.folder, "serve.txt");
  private readonly trusted = path.join(this.folder, "trusted.pem");
  private server!: Server;

  /** Damit findet der Agent das nachgestellte Programm. */
  readonly env = {
    PATH: `${path.join(__dirname, "bin")}${path.delimiter}${process.env.PATH}`,
    FAKE_TAILSCALE_FILE: this.file,
    SSL_CERT_FILE: this.trusted,
  };

  async start() {
    const [key, cert] = ["key.pem", "cert.pem"].map((name) => path.join(this.folder, name));
    const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-days", "2"];
    const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...subject];
    execFileSync("openssl", args, { stdio: "ignore" });
    // Der Agent traut dem Zertifikat dieses Netzes und weiterhin allen, denen er sonst auch traut.
    const usual = process.env.SSL_CERT_FILE;
    const known = usual ? readFileSync(usual, "utf8") : rootCertificates.join("\n");
    writeFileSync(this.trusted, `${known}\n${readFileSync(cert, "utf8")}`);
    this.server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (incoming, outgoing) => {
      const target = this.targetOf(incoming.url ?? "/");
      if (!target) return void outgoing.writeHead(404).end();
      const headers = { ...incoming.headers, "x-forwarded-for": "100.64.0.9" };
      const forwarded = request(target, { method: incoming.method, headers }, (answer) => {
        outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(outgoing);
      });
      forwarded.on("error", () => outgoing.destroy());
      outgoing.on("close", () => forwarded.destroy());
      incoming.pipe(forwarded);
    });
    await new Promise<void>((resolve) => this.server.listen(TAILNET_PORT, "localhost", resolve));
  }

  /** Auf einem Server stellt schon das Installationsskript alles bereit, nicht erst der Agent. */
  openServer() {
    const routes = [["/", WEB_URL], ["/api", `${BACKEND_URL}/api`], ["/api/oauth", `${WEB_URL}/api/oauth`]];
    writeFileSync(this.file, routes.map(([path, target]) => `--set-path=${path} ${target}\n`).join(""));
  }

  async stop() {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    rmSync(this.folder, { recursive: true, force: true });
  }

  // Es gilt der längste Pfad, der passt. Ihn ersetzt Tailscale durch das Ziel.
  private targetOf(url: string): string | null {
    const lines = existsSync(this.file) ? readFileSync(this.file, "utf8").trim().split("\n") : [];
    const [route] = lines
      .map((line) => /--set-path=(\S+) (\S+)/.exec(line)!)
      .map(([, mount, target]) => ({ mount: mount.replace(/\/$/, ""), target }))
      .filter(({ mount }) => url === mount || url.startsWith(`${mount}/`) || url.startsWith(`${mount}?`))
      .sort((a, b) => b.mount.length - a.mount.length);
    return route ? route.target + url.slice(route.mount.length) : null;
  }
}
