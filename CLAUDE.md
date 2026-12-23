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
