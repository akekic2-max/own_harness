# CLAUDE.md – Marketing-Harness

Eigener Code liegt unter `apps/` (Start und Aufbau: `apps/README.md`, Stand und nächste Schritte:
`apps/docs/plan.md`). `libs/` und `examples/` stammen aus Deep Agents und bleiben unverändert; dort
gilt `AGENTS.md`.

## Tools: erst testen, dann weiterbauen

- Jedes Tool, das eingebaut wird, testet Claude selbst auf seine Funktion: Der Agent ruft es
  wirklich auf, und das Ergebnis wird geprüft. Ein grüner Build oder ein nachgestellter Aufruf
  allein reicht nicht.
- Solange ein Tool nicht funktioniert, wird kein neues implementiert.
- Lässt sich ein Tool nicht testen, etwa weil ein API-Schlüssel oder eine Anmeldung fehlt, gilt es
  als nicht funktionierend. Claude nennt dann das Tool und was für den Test gebraucht wird.

## Skills nutzen

- Nutze beim Bau von Tools die Skills von Matt Pocock (Plugin `mattpocock-skills`).
- Wähle je nach Anforderung selbst den passenden Skill, zum Beispiel beim Klären, Planen, Bauen,
  Testen, Prüfen oder bei der Fehlersuche.
- Sind die Skills nicht verfügbar, sag das kurz und arbeite ohne sie weiter.

## Code einfach halten

- **KISS:** Wähle die einfachste Lösung, die funktioniert.
- **YAGNI:** Baue nur, was jetzt gebraucht wird, nichts auf Vorrat.
- **DRY:** Schreibe dieselbe Logik nicht mehrfach. Fasse aber nur zusammen, was wirklich
  zusammengehört.
- **Eine Aufgabe pro Baustein:** Jede Funktion und jede Datei hat genau einen Zweck.
- **Klare Trennung:** Oberfläche, Logik und Daten bleiben getrennt. Ein Tool hängt möglichst nicht
  von anderen ab.
- **Lesbarkeit vor Cleverness:** Klare Namen, kurze Funktionen, wenig Verschachtelung.
- **Kommentare:** Über jedem Abschnitt steht kurz, in einfachen Worten und auf Deutsch, worum es
  geht und warum es so gelöst ist.
