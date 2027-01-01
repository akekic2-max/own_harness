import { api } from "./api";
import {
  forgetConnection,
  invitationCode,
  isUnreachable,
  ownUrl,
  phoneLinkCode,
  savedConnection,
  saveConnection,
} from "./connection";

const USED_INVITATION = "usedInvitation";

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

/**
 * Löst die Einladung ein, mit der die App installiert wurde, und speichert den eigenen Zugangscode. Die Einladung gilt
 * nur einmal. Darum wird sofort gespeichert, und beim nächsten Start zählt sie nicht mehr.
 */
export async function joinFromLink(): Promise<void> {
  const invitation = invitationCode();
  if (!invitation || localStorage.getItem(USED_INVITATION) === invitation) return;
  try {
    const { access_code } = await api.join(ownUrl(), invitation);
    saveConnection({ url: ownUrl(), code: access_code, fileToken: "" });
  } catch (failure) {
    // War sie schon abgelaufen, kam man mit einem eingetippten Zugangscode hinein. Der gilt dann weiter.
    if (isUnreachable(failure) || !savedConnection()) throw failure;
  }
  localStorage.setItem(USED_INVITATION, invitation);
}
