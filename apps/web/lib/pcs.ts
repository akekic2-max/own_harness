import { api } from "./api";
import {
  connection,
  INVITATION_PREFIX,
  isOpenedRemotely,
  ownUrl,
  saveConnection,
  type AgentConnection,
} from "./connection";
import { forgetAside, moveTo } from "./perPc";

/** Ein PC oder Server, auf dem eigene Bots laufen. Ohne Namen ist es der PC, an dem man sitzt. */
export type Pc = AgentConnection & { name: string };

const KEY = "pcs";
const HEALTH_MS = 5000;

/** So viele Ziffern hat der kurze Code, den der andere PC zeigt. */
export const CODE_LENGTH = 6;

function savedPcs(): Pc[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Pc[];
  } catch {
    return [];
  }
}

const savePcs = (pcs: Pc[]) => localStorage.setItem(KEY, JSON.stringify(pcs));

/**
 * Alle bekannten PCs, dieser zuerst. Der gerade benutzte ist immer dabei, auch wenn er bei der Einrichtung als
 * Server verbunden wurde. Seine Zugangsdaten kommen aus der Verbindung, denn nur dort ist ein erneuerter Code.
 */
export function listPcs(): Pc[] {
  const now = connection();
  // Über Tailscale geöffnet, etwa auf einem Tablet, gehört die Seite fest zu dem PC in der Adresse.
  const ownName = isOpenedRemotely() ? window.location.hostname.split(".")[0] : "";
  const own: Pc = { name: ownName, url: ownUrl(), code: "", fileToken: "" };
  const known = savedPcs();
  const all = known.some((pc) => pc.url === own.url) ? known : [own, ...known];
  if (!all.some((pc) => pc.url === now.url)) all.push({ ...now, name: new URL(now.url).hostname });
  return all
    .map((pc) => (pc.url === now.url ? { ...pc, ...now } : pc))
    .sort((a, b) => Number(isThisPc(b)) - Number(isThisPc(a)));
}

export const isThisPc = (pc: { url: string }) => !isOpenedRemotely() && pc.url === ownUrl();

/** Der PC, dessen Bots gerade zu sehen sind. */
export const currentPc = () => listPcs().find((pc) => pc.url === connection().url)!;

/** Ob die Bots auf einem anderen Gerät laufen als dem, an dem man sitzt. */
export const isAgentElsewhere = () => !isThisPc(connection());

/** Ob diese App ihre Bots gerade von einem anderen PC oder Server holt. Auf dem Handy ist das kein Wechsel. */
export const usesOtherPc = () => isAgentElsewhere() && !isOpenedRemotely();

// Geladen wird neu, damit von den Bots und Chats des bisherigen PCs nichts übrig bleibt.
/** Zeigt ab jetzt die Bots von diesem PC. */
export function switchTo({ name: _name, ...next }: Pc) {
  savePcs(listPcs());
  moveTo(next.url, connection().url);
  saveConnection(next);
  window.location.reload();
}

/** Ein kurzer Code und eine Einladung gelten nur einmal. Dafür gibt es den richtigen Zugangscode. */
export async function accessCode(url: string, code: string): Promise<string> {
  const isShort = code.length === CODE_LENGTH && /^\d+$/.test(code);
  if (isShort) return (await api.pair(url, code)).access_code;
  if (code.startsWith(INVITATION_PREFIX)) return (await api.join(url, code)).access_code;
  return code;
}

/** Prüft den Zugang und merkt sich den PC. Kommt einer schon vor, gilt der neue Name und Zugangscode. */
export async function addPc(name: string, url: string, code: string): Promise<Pc> {
  const access = await accessCode(url, code);
  const { file_token } = await api.setup({ url, code: access });
  const pc = { name, url, code: access, fileToken: file_token };
  savePcs([...listPcs().filter((known) => known.url !== url), pc]);
  return pc;
}

/** Vergisst einen PC. Seine Bots und Chats bleiben dort. */
export function removePc(pc: Pc) {
  savePcs(listPcs().filter((known) => known.url !== pc.url));
  forgetAside(pc.url);
}

/** Ob die Bots auf diesem PC gerade antworten. */
export async function isReachable(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(HEALTH_MS) })).ok;
  } catch {
    return false;
  }
}
