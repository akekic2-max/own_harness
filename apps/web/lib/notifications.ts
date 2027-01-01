import { api } from "./api";

const WORKER = "/notifications.js";

/** Auf dem iPhone geht es erst, wenn die App auf dem Home-Bildschirm liegt, und überall nur über https. */
export const canNotify = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Die Anmeldung dieses Geräts, oder „null“. */
async function subscription(): Promise<PushSubscription | null> {
  if (!canNotify()) return null;
  const worker = await navigator.serviceWorker.getRegistration();
  return (await worker?.pushManager.getSubscription()) ?? null;
}

export const isNotifying = async () => (await subscription()) !== null;

/** Fragt um Erlaubnis und meldet das Gerät an. Falsch, wenn die Person ablehnt. */
export async function startNotifying(): Promise<boolean> {
  // Muss als Erstes kommen: Safari fragt nur direkt nach dem Antippen.
  if ((await Notification.requestPermission()) !== "granted") return false;
  const { key } = await api.pushKey();
  await navigator.serviceWorker.register(WORKER, { updateViaCache: "none" });
  const worker = await navigator.serviceWorker.ready;
  // Eine alte Anmeldung kann zu einem anderen Agent gehören, dann nähme der Browser die neue nicht an.
  await (await worker.pushManager.getSubscription())?.unsubscribe();
  const device = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await api.addPushDevice(device.toJSON());
  return true;
}

export async function stopNotifying() {
  const device = await subscription();
  if (!device) return;
  await device.unsubscribe();
  await api.removePushDevice(device.endpoint);
}

/** Meldet ein angemeldetes Gerät bei jedem Start neu an, etwa nach einem neuen Zugangscode. */
export async function renewNotifying() {
  const device = await subscription();
  if (device) await api.addPushDevice(device.toJSON());
}
