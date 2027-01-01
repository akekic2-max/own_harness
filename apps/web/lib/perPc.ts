export const TABS = "tabs";
export const DRAFTS = "drafts";
export const LAST_AGENT = "lastAgent";

/**
 * Was zu den Bots eines bestimmten PCs gehört: offene Tabs, angefangene Nachrichten und der letzte Bot. Beim
 * Wechsel legt `moveTo` das beiseite und holt zurück, was beim letzten Mal auf dem anderen PC offen war.
 */
const KEYS = [TABS, DRAFTS, LAST_AGENT];

const asideKey = (key: string, url: string) => `${key}@${url}`;

// Bis die Seite nach dem Wechsel neu lädt, vergeht ein Moment. Trifft dann noch eine Antwort ein, dürfen die
// alten Tabs nicht über die des anderen PCs geschrieben werden.
let leaving = false;

/** Merkt sich etwas für den PC, mit dem die App gerade arbeitet. */
export function rememberHere(key: string, value: string) {
  if (!leaving) localStorage.setItem(key, value);
}

/** Ab jetzt merkt sich dieses Fenster nichts mehr, weil es gleich neu lädt. */
export function stopRemembering() {
  leaving = true;
}

/** Tauscht die Angaben des einen PCs gegen die des anderen. */
export function moveTo(next: string, previous: string) {
  stopRemembering();
  for (const key of KEYS) {
    put(asideKey(key, previous), localStorage.getItem(key));
    put(key, localStorage.getItem(asideKey(key, next)));
    localStorage.removeItem(asideKey(key, next));
  }
}

/** Löscht, was für einen entfernten PC beiseitelag. */
export function forgetAside(url: string) {
  for (const key of KEYS) localStorage.removeItem(asideKey(key, url));
}

function put(key: string, value: string | null) {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}
