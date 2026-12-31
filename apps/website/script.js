// Bewegung: Was ins Bild kommt, erscheint. Liegt es wieder unter dem Bild, beginnt es beim nächsten Mal von vorn. Die Reihenfolge innerhalb einer Karte steht in --nr.
const bewegt = document.documentElement.classList.contains("bewegt");

if (bewegt) {
  for (const gruppe of document.querySelectorAll(".nacheinander")) {
    gruppe
      .querySelectorAll("tr, li, .zwischen, .betreffe, .rat, .farben i")
      .forEach((teil, nr) => teil.style.setProperty("--nr", nr));
  }

  const beobachter = new IntersectionObserver(
    (eintraege) => {
      for (const { isIntersecting, boundingClientRect, target } of eintraege) {
        if (isIntersecting && !target.classList.contains("da")) {
          target.classList.add("da");
          if (target.matches(".bildideen")) heranfahren(target);
        } else if (!isIntersecting && boundingClientRect.top > innerHeight) {
          target.classList.remove("da");
        }
      }
    },
    { threshold: [0, 0.12] },
  );
  document.querySelectorAll(".auf").forEach((teil) => beobachter.observe(teil));
}

// Kamerafahrt: Alle Bildideen beginnen mit dem ganzen Zimmer und fahren auf ihren Ausschnitt zu.
function heranfahren(bilder) {
  const weit = [0, 0, 900, 1200];
  const fahrten = [...bilder.querySelectorAll("svg")].map((bild) => ({
    bild,
    ziel: (bild.dataset.ziel ??= bild.getAttribute("viewBox")).split(" ").map(Number),
  }));
  const dauer = 1600;
  const beginn = performance.now() + 500;

  function schritt(jetzt) {
    const anteil = Math.min(Math.max((jetzt - beginn) / dauer, 0), 1);
    const weich = 1 - (1 - anteil) ** 3;
    for (const { bild, ziel } of fahrten) {
      bild.setAttribute("viewBox", weit.map((von, i) => von + (ziel[i] - von) * weich).join(" "));
    }
    if (anteil < 1) requestAnimationFrame(schritt);
  }
  schritt(performance.now());
}

// Auswahl in einer Knopfgruppe: Genau ein Knopf ist gedrückt.
function auswaehlen(knopf) {
  for (const anderer of knopf.parentElement.children) {
    anderer.setAttribute("aria-pressed", String(anderer === knopf));
  }
}

// Betreff: Die Wahl beim Kampagnen-Bot steht weiter unten in der Freigabe.
for (const knopf of document.querySelectorAll(".betreffe button")) {
  knopf.addEventListener("click", () => {
    auswaehlen(knopf);
    document.getElementById("betreff").textContent = knopf.textContent;
  });
}

// Freigabe: Der Text unter den Knöpfen sagt, was danach passieren würde.
for (const knopf of document.querySelectorAll(".antworten button")) {
  knopf.addEventListener("click", () => {
    document.querySelector(".folge").textContent = knopf.dataset.folge;
  });
}

// Befehl: Der passende steht schon da, der andere ist einen Klick entfernt.
const systeme = document.querySelectorAll(".system button");

function systemZeigen(knopf) {
  auswaehlen(knopf);
  for (const zeile of document.querySelectorAll(".zeile")) {
    zeile.hidden = zeile.dataset.fuer !== knopf.dataset.system;
  }
  document.getElementById("kopiert").textContent = "";
}

systeme.forEach((knopf) => knopf.addEventListener("click", () => systemZeigen(knopf)));
systemZeigen(systeme[/Mac|Linux|X11/.test(navigator.userAgent) ? 1 : 0]);

// Kopieren: Klappt es nicht, wird der Befehl markiert, damit man ihn selbst kopieren kann.
document.getElementById("kopieren").addEventListener("click", async () => {
  const befehl = document.querySelector(".zeile:not([hidden]) code");
  const meldung = document.getElementById("kopiert");
  try {
    await navigator.clipboard.writeText(befehl.textContent);
    meldung.textContent = "Kopiert";
  } catch {
    getSelection().selectAllChildren(befehl);
    meldung.textContent = "Der Befehl ist markiert. Kopiere ihn mit Strg+C oder Cmd+C.";
  }
});
