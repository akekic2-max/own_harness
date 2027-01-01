// Die Reise: Beim Scrollen läuft jeder Bot von Station zu Station durch die ganze Seite.
// Unterwegs bleibt er am Seitenrand und wechselt die Seite nur in der Lücke zwischen zwei Abschnitten,
// damit er keinen Text verdeckt. Alle Orte sind Orte auf der Seite, nicht im Fenster.
if (document.documentElement.classList.contains("bewegt")) {
  const ebene = document.createElement("div");
  ebene.className = "reise";
  ebene.setAttribute("aria-hidden", "true");

  // Ein Bot je Farbe, mit all seinen Stationen von oben nach unten
  const bots = [...new Set([...document.querySelectorAll(".halt")].map((halt) => halt.dataset.bot))].map((farbe) => {
    const stationen = [...document.querySelectorAll(`.halt[data-bot=${farbe}]`)];
    const figur = document.createElement("span");
    const bild = document.createElement("img");
    bild.src = stationen[0].src;
    bild.alt = "";
    figur.style.setProperty("--seite", stationen[0].matches(".links") ? -1 : 1);
    figur.append(bild);
    ebene.append(figur);
    return { figur, stationen, weg: [] };
  });
  document.body.append(ebene);
  document.body.classList.add("reist");

  // Wo eine Station liegt: Mitte, Breite, Neigung und die nähere Seite (-1 links, 1 rechts)
  function ortVon(station) {
    const kasten = station.getBoundingClientRect();
    const x = kasten.left + kasten.width / 2;
    return {
      x,
      y: kasten.top + scrollY + kasten.height / 2,
      breite: station.offsetWidth,
      dreh: parseFloat(getComputedStyle(station).rotate) || 0,
      seite: x < innerWidth / 2 ? -1 : 1,
      inReihe: station.parentElement.matches(".reihe"),
      luecke: station.closest("section, header").getBoundingClientRect().top + scrollY,
    };
  }

  // Der Weg eines Bots: Punkte mit dem Scrollstand „bei“, an dem er dort sein soll.
  // Von einer Station geht es waagrecht zum Rand, am Rand hinunter und waagrecht zur nächsten Station.
  function wegPlanen({ stationen }, nummer) {
    const hoehe = innerHeight;
    const klein = Math.max(innerWidth * 0.075, 46);
    const rand = innerWidth < 760 ? -0.05 : 0.12;
    const drehungen = Math.max(1, Math.round(innerWidth / (Math.PI * klein)));
    const weg = [];
    let runden = 0;
    const amRand = (seite, y, bei) =>
      weg.push({ x: seite < 0 ? klein * rand : innerWidth - klein * rand, y, breite: klein, dreh: seite * -18 + runden, bei });

    const orte = stationen.filter((station) => station.offsetWidth > 0).map(ortVon);
    orte.forEach((ort, i) => {
      const naechster = orte[i + 1];
      const imAnfang = ort.luecke < 1;

      // Ankommen. Wer erst später dazukommt, wartet schon am Rand.
      if (!imAnfang) {
        const reihenplatz = ort.inReihe ? (nummer - 2) * klein * 0.95 : 0;
        amRand(ort.seite, ort.y + reihenplatz, ort.y - hoehe * 0.8 + nummer * hoehe * 0.03);
      }
      const hier = { ...ort, dreh: ort.dreh + runden };
      weg.push({ ...hier, bei: imAnfang ? 0 : ort.y - hoehe * 0.6 + nummer * hoehe * 0.03 });
      if (!naechster) return;

      // Weggehen, spätestens rechtzeitig für den Seitenwechsel vor der nächsten Station
      const wechselt = naechster.seite !== ort.seite;
      const querAb = naechster.luecke - hoehe * 0.95 + nummer * hoehe * 0.05;
      const losBei = Math.min(ort.y - hoehe * 0.24, querAb - hoehe * 0.5);
      weg.push({ ...hier, bei: Math.max(losBei, 0) });
      amRand(ort.seite, ort.y, losBei + hoehe * 0.16);
      amRand(ort.seite, losBei + hoehe * (0.6 + nummer * 0.14), losBei + hoehe * 0.4);
      if (wechselt) {
        amRand(ort.seite, naechster.luecke, querAb);
        runden += naechster.seite * 360 * drehungen;
        amRand(naechster.seite, naechster.luecke, querAb + hoehe * 0.3);
      }
    });

    // Zwischen zwei Punkten liegt immer etwas Strecke, und die letzte Station wird vor dem Seitenende erreicht
    const abstand = hoehe * 0.08;
    for (let i = 1; i < weg.length; i++) weg[i].bei = Math.max(weg[i].bei, weg[i - 1].bei + abstand);
    let spaetestens = document.documentElement.scrollHeight - hoehe;
    for (let i = weg.length - 1; i > 0; i--) {
      weg[i].bei = Math.min(weg[i].bei, spaetestens);
      spaetestens = weg[i].bei - abstand;
    }
    return weg;
  }

  // Zwischen zwei Punkten gleitet der Bot weich
  function zeichnen({ figur, weg }, stand) {
    const i = weg.findIndex((punkt) => punkt.bei > stand);
    const nach = i < 0 ? weg.at(-1) : weg[i];
    const von = i > 0 ? weg[i - 1] : nach;
    const anteil = nach === von ? 1 : (stand - von.bei) / (nach.bei - von.bei);
    const weich = anteil * anteil * (3 - 2 * anteil);
    const wert = (name) => von[name] + (nach[name] - von[name]) * weich;
    figur.style.transform = `translate(${wert("x")}px, ${wert("y")}px) rotate(${wert("dreh")}deg) scale(${wert("breite") / 100})`;
  }

  // Die Bots folgen dem Scrollen mit etwas Nachlauf. Steht alles still, wird nicht weiter gerechnet.
  let stand = scrollY;
  let laeuft = false;
  function schritt() {
    stand += (scrollY - stand) * 0.14;
    if (Math.abs(scrollY - stand) < 0.5) stand = scrollY;
    bots.forEach((bot) => zeichnen(bot, stand));
    laeuft = stand !== scrollY;
    if (laeuft) requestAnimationFrame(schritt);
  }
  function weiter() {
    if (laeuft) return;
    laeuft = true;
    requestAnimationFrame(schritt);
  }

  // Ändert sich die Größe der Seite, liegen die Stationen woanders
  new ResizeObserver(() => {
    bots.forEach((bot, nummer) => (bot.weg = wegPlanen(bot, nummer)));
    weiter();
  }).observe(document.body);
  addEventListener("scroll", weiter, { passive: true });
}
