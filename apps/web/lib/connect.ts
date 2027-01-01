import { api } from "./api";
import { forgetConnection, isUnreachable, phoneLinkCode, savedConnection, saveConnection } from "./connection";

/**
 * Verbindet dieses Gerät mit einem Agent. Die Verbindung wird erst gespeichert und dann geprüft, weil jede
 * Anfrage die gespeicherte Adresse nutzt. Klappt es nicht, gilt wieder die bisherige.
 */
export async function connectTo(url: string, code: string): Promise<void> {
  const before = savedConnection();
  saveConnection({ url, code, fileToken: "" });
  try {
    const { file_token } = await api.setup();
    saveConnection({ url, code, fileToken: file_token });
  } catch (failure) {
    if (before) saveConnection(before);
    else forgetConnection();
    throw failure;
  }
}

/** Übernimmt den Zugangscode aus dem QR-Code. Falsch, wenn die Adresse keinen enthält. */
export async function connectFromLink(): Promise<boolean> {
  const code = phoneLinkCode();
  if (!code) return false;
  // Der Code soll nicht in der Adresszeile und im Verlauf des Browsers stehen bleiben. Antwortet gerade niemand,
  // braucht ihn aber der nächste Versuch noch.
  const forgetCode = () => window.history.replaceState(null, "", window.location.pathname);
  try {
    await connectTo(window.location.origin, code);
  } catch (failure) {
    if (!isUnreachable(failure)) forgetCode();
    throw failure;
  }
  forgetCode();
  return true;
}
