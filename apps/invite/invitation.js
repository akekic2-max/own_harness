// Was in einer Einladung steht und welcher Befehl daraus wird. Den Link baut apps/api/harness_api/invitations.py.
const SCRIPTS = "https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps";

// Jeder kann einen Link zu dieser Seite bauen, und was darin steht, landet in einem Befehl. Darum gilt nur, was
// genau so aussieht wie erwartet. Der Server muss ein Gerät in einem Tailscale-Netz sein.
const EXPECTED = {
  server: /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net(:\d{1,5})?$/,
  code: /^inv_[A-Za-z0-9_-]{20,80}$/,
  tailscale: /^https:\/\/login\.tailscale\.com\/[A-Za-z0-9_/-]+$/,
};

/** Liest die Einladung aus der Adresse. „null“, wenn etwas fehlt oder anders aussieht als erwartet. */
export function readInvitation(hash) {
  const parts = new URLSearchParams(hash.slice(1));
  const [server, code, tailscale] = ["server", "code", "tailscale"].map((name) => parts.get(name));
  const valid =
    EXPECTED.server.test(server ?? "") &&
    EXPECTED.code.test(code ?? "") &&
    (tailscale === null || EXPECTED.tailscale.test(tailscale));
  return valid ? { server, code, tailscale } : null;
}

// Windows führt Skripte von sich aus nicht aus. Die Erlaubnis gilt nur für das zweite PowerShell, und die
// Einladung steht davor, weil sie in den doppelten Anführungszeichen verloren ginge.
/** Der Befehl, der die App installiert und mit der Einladung öffnet. */
export function commandFor(system, { server, code }) {
  const link = `${server}/#einladung=${code}`;
  return system === "windows"
    ? `$env:HARNESS_INVITATION='${link}'; powershell -ExecutionPolicy ByPass -c "irm ${SCRIPTS}/install-device.ps1 | iex"`
    : `curl -fsSL ${SCRIPTS}/install-device.sh | HARNESS_INVITATION='${link}' sh`;
}
