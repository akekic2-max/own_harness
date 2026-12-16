# CLAUDE.md – Marketing-Harness auf Basis von Deep Agents

Dieses Repo enthält zwei Dinge:

1. **Upstream-Code von LangChain Deep Agents** unter `libs/` und `examples/`. Das ist eine Kopie des
   offiziellen Monorepos. Für diesen Teil gilt weiterhin `AGENTS.md`.
2. **Unser eigenes Produkt, die Marketing-Harness**, unter `apps/`. Für diesen Teil gilt diese Datei.

## Ziel des Produkts

Eine Web-Oberfläche, in der ein Marketing-Team gemeinsam mit KI-Agents arbeitet.

- Jede Mitarbeiterin und jeder Mitarbeiter hat **einen eigenen Agent**, der für die jeweilige
  Aufgabe arbeitet. Die ersten drei Agent-Vorlagen decken die täglichen Aufgaben des Teams ab:
  - **Kampagnen:** Kampagnen planen und erstellen (Ziel, Zielgruppe, Botschaft, Kanäle, Texte).
  - **Konkurrenzanalyse:** Wettbewerber recherchieren, vergleichen und zusammenfassen.
  - **Visuals:** Bilder und Videos mit KI erstellen (Briefing, Prompts, Varianten).
- Agents können **miteinander in Kontakt treten**: in Gruppenchats per `@`-Erwähnung und über ein
  Tool, mit dem ein Agent einen Kollegen-Agent um Zuarbeit bittet.
- Das Interface ist **minimalistisch, aber effektiv**. Wer es zum ersten Mal öffnet, soll sich ohne
  Einschulung zurechtfinden.
- Design-Orientierung: **Grok Bot (xAI)**. Linke Sidebar mit den eigenen Agents und Gruppenchats,
  ein Chatfenster in der Mitte, Composer unten mit `@`-Erwähnung und Datei-Upload, Antworten als
  Text oder Karten (z. B. Freigabe-Karten), eine Bibliothek für Dateien und Ergebnisse.
  Nur die Struktur übernehmen, keine Logos, Namen oder Assets von xAI.

Login und Benutzerverwaltung kommen bewusst später. Zuerst bauen wir die Oberfläche aus und
testen, wie gut sie funktioniert. Danach folgt eine **Knowledge Factory** (gemeinsame
Wissensbasis); ihr Aufbau wird noch festgelegt, also nichts dafür vorwegnehmen.

Wir starten klein und bauen gemeinsam aus. Keine Funktion bauen, die nicht im aktuellen Schritt
des Plans steht.

## Grundregeln

- **`libs/` und `examples/` nicht ändern.** Deep Agents wird als Abhängigkeit genutzt
  (`deepagents` aus PyPI). Fehlt eine Erweiterungsmöglichkeit, erst über Middleware, Tools,
  Subagents oder Backends lösen, bevor jemand den Upstream-Code anfasst.
- Keine privaten (`_`-präfixierten) Module oder Symbole aus `deepagents` importieren.
- Agent-Bausteine von Deep Agents wiederverwenden statt neu bauen: `create_deep_agent`,
  Filesystem-Backends, Subagents, Memory, Skills, Human-in-the-loop.
- Neue Abhängigkeiten nur mit Begründung hinzufügen.
- Modell-IDs nie aus dem Gedächtnis schreiben, sondern in der offiziellen Doku des Anbieters prüfen.
  Als Modell läuft für den Anfang Claude. Die Anbindung kommt aus der Konfiguration
  (`AGENT_MODEL`, z. B. `anthropic:<model-id>`), damit sie später austauschbar bleibt.
- Keine Secrets oder Kundendaten committen. Konfiguration über `.env` (liegt nicht im Repo),
  Vorlage in `.env.example`.
- Datenschutz: Das Team sitzt in der EU. Personenbezogene Daten nur speichern, wo nötig, und
  Hosting- sowie Modell-Entscheidungen mit DSGVO im Blick treffen.

## Geplante Struktur

```text
apps/
  api/        Python-Backend: FastAPI + deepagents, ein Agent pro Mitarbeiter
  web/        Frontend: Next.js (TypeScript), Tailwind, shadcn/ui
```

Die Struktur ist ein Vorschlag aus der Planungsphase. Wenn sie sich ändert, diese Datei anpassen.

### Backend (`apps/api`)

- Python 3.12, Paketverwaltung mit `uv`, Linting mit `ruff`, Tests mit `pytest`.
- Pro Mitarbeiter ein Agent-Profil: Name, Vorlage (Kampagnen, Konkurrenzanalyse, Visuals),
  System-Prompt aus der Vorlage, erlaubte Tools. Profile liegen anfangs in einer Konfigurationsdatei,
  ohne Login.
- Gesprächsverlauf über einen LangGraph-Checkpointer (lokal SQLite, später Postgres).
  Langzeit-Memory pro Agent über den LangGraph Store, getrennt nach Agent-ID.
- Antworten werden per Server-Sent Events an das Frontend gestreamt.
- Agent-zu-Agent-Kommunikation läuft immer über das Backend, nie direkt zwischen Prozessen.
  Jede Anfrage an einen fremden Agent wird protokolliert und ist im UI sichtbar.

### Frontend (`apps/web`)

- Drei Bereiche, nicht mehr: Sidebar, Chat, Composer. Zusätzliche Panels nur, wenn ein Schritt
  des Plans sie verlangt.
- Klare deutsche Beschriftungen, keine Fachbegriffe wie "Thread", "Checkpoint" oder "Tool Call"
  in der Oberfläche.
- Hell- und Dunkelmodus, gut lesbar, tastaturbedienbar.

## Code-Konventionen

- Code, Bezeichner und Docstrings auf Englisch; UI-Texte auf Deutsch.
- Python: Type Hints überall, Google-Style-Docstrings für öffentliche Funktionen, kurze Funktionen.
- TypeScript: `strict` an, keine `any`.
- Tests für beobachtbares Verhalten, nicht für interne Aufrufreihenfolgen.

## Arbeitsweise mit Claude

- Vor jedem größeren Schritt kurz den Plan nennen und auf Freigabe warten.
- Kleine, überprüfbare Änderungen; ein Pull Request pro Schritt.
- Commit-Titel nach Conventional Commits, z. B. `feat(api): add per-user agent profiles`.
- Unklarheiten erfragen statt raten.
