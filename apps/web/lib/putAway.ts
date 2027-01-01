/** Ob das Handy oder Tablet gerade weggelegt ist oder eine andere App zeigt. Gedreht ist es breiter, zählt aber auch. */
const isPutAway = () => document.visibilityState === "hidden" && matchMedia("(pointer: coarse)").matches;

/** Ruft `stop` auf, sobald das Handy weggelegt ist. Zurück kommt, womit man das wieder abstellt. */
export function onPutAway(stop: () => void): () => void {
  const check = () => {
    if (isPutAway()) stop();
  };
  check();
  document.addEventListener("visibilitychange", check);
  return () => document.removeEventListener("visibilitychange", check);
}

/** Wartet, bis jemand auf das Handy schaut. Am Computer geht es gleich weiter. */
export async function untilLookedAt() {
  while (isPutAway()) {
    await new Promise((resolve) => document.addEventListener("visibilitychange", resolve, { once: true }));
  }
}
