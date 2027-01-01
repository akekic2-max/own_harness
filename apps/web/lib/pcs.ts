import { api } from "./api";
import { connection, isOpenedRemotely, ownUrl, saveConnection, type AgentConnection } from "./connection";
import { forgetAside, moveTo, stopRemembering } from "./perPc";

/** Ein PC oder Server, auf dem eigene Bots laufen. Ohne Namen ist es der PC, an dem man sitzt. */
export type Pc = AgentConnection & { name: string };

const KEY = "pcs";
const HEALTH_MS = 5000;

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
  const own: Pc = { name: "", url: ownUrl(), code: "", fileToken: "" };
  const known = savedPcs();
  const all = known.some((pc) => pc.url === own.url) ? known : [own, ...known];
  if (!all.some((pc) => pc.url === now.url)) all.push({ ...now, name: new URL(now.url).hostname });
  return all
    .map((pc) => (pc.url === now.url ? { ...pc, ...now } : pc))
    .sort((a, b) => Number(isThisPc(b)) - Number(isThisPc(a)));
}

export const isThisPc = (pc: { url: string }) => pc.url === ownUrl();

/** Der PC, dessen Bots gerade zu sehen sind. */
export const currentPc = () => listPcs().find((pc) => pc.url === connection().url)!;

/** Ob die Bots auf einem anderen Gerät laufen als dem, an dem man sitzt. */
export const isAgentElsewhere = () => isOpenedRemotely() || !isThisPc(connection());

// Geladen wird neu, damit von den Bots und Chats des bisherigen PCs nichts übrig bleibt.
/** Zeigt ab jetzt die Bots von diesem PC. */
export function switchTo({ name: _name, ...next }: Pc) {
  savePcs(listPcs());
  moveTo(next.url, connection().url);
  saveConnection(next);
  window.location.reload();
}

/** Ein kurzer Code und eine Einladung gelten nur einmal. Dafür gibt es den richtigen Zugangscode. */
async function accessCode(url: string, code: string): Promise<string> {
  if (/^\d{6}$/.test(code)) return (await api.pair(url, code)).access_code;
  if (code.startsWith("inv_")) return (await api.join(url, code)).access_code;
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
export async function answers(url: string): Promise<boolean> {
  try {
    return (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(HEALTH_MS) })).ok;
  } catch {
    return false;
  }
}

/**
 * Wechselt ein anderes Fenster den PC, zieht dieses nach. Die Verbindung gilt für alle Fenster, sonst fragte
 * dieses den neuen PC nach Chats vom alten. Liefert, wie man das Mithören beendet.
 */
export function followOtherWindows(): () => void {
  const urlIn = (value: string | null) =>
    value ? (JSON.parse(value) as AgentConnection).url : ownUrl();
  const onStorage = (event: StorageEvent) => {
    if (event.key !== "connection" || urlIn(event.oldValue) === urlIn(event.newValue)) return;
    stopRemembering();
    window.location.reload();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
