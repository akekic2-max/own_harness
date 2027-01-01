import { api } from "./api";
import { forgetConnection, phoneLinkCode, saveConnection } from "./connection";

/**
 * Verbindet dieses Gerät mit einem Agent. Die Verbindung wird erst gespeichert und dann geprüft, weil jede
 * Anfrage die gespeicherte Adresse nutzt. Klappt es nicht, wird sie wieder gelöscht.
 */
export async function connectTo(url: string, code: string): Promise<void> {
  saveConnection({ url, code, fileToken: "" });
  try {
    const { file_token } = await api.setup();
    saveConnection({ url, code, fileToken: file_token });
  } catch (failure) {
    forgetConnection();
    throw failure;
  }
}

/** Übernimmt den Zugangscode aus dem QR-Code. Falsch, wenn die Adresse keinen enthält. */
export async function connectFromLink(): Promise<boolean> {
  const code = phoneLinkCode();
  if (!code) return false;
  // Der Code soll nicht in der Adresszeile und im Verlauf des Browsers stehen bleiben.
  window.history.replaceState(null, "", window.location.pathname);
  await connectTo(window.location.origin, code);
  return true;
}
