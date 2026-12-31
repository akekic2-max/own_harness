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

## Nichts Persönliches ins Repository

Das Repository ist öffentlich, und jede Installation beginnt mit seinem Inhalt.

- Hinein kommt nur, was das Projekt selbst betrifft. Nie hinein kommen Angaben über eine echte Person,
  ihre Firma, ihre Kunden oder andere Projekte, also Namen, E-Mail-Adressen, Benutzerordner, echtes
  Firmenwissen und Zugangsdaten.
- Was in Chats mit Claude zur Sprache kommt, bleibt dort: persönliche Pläne und Vorlieben, eigene Geräte,
  Konten und Abos, wörtliche Zitate, geteilte Dateien. Ins Repository kommt nur die Entscheidung für das
  Projekt, sachlich und ohne Bezug auf die Person.
- Das gilt für jede Datei, besonders für Markdown wie Pläne, Notizen und Anleitungen, und auch für
  Kommentare, Tests, Beispiele, Bilder, Commits und Texte von Pull Requests.
- Vor jedem Commit prüft Claude die Änderungen darauf. Im Zweifel bleibt eine Angabe draußen.
- Beispiele und Tests nutzen erfundene Namen wie „Mia“ oder „Rösterei Nordhang“.
- Was die App über eine Person wissen muss, fragt sie bei der Einrichtung und speichert es im
  Datenordner.
- Ausnahme ist die GitHub-Adresse des Repositorys, weil die Installation sie braucht.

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
