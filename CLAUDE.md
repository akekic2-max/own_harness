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

- **`libs/` und `examples/` nicht ändern.** Deep Agents wird aus `libs/deepagents` als
  Abhängigkeit eingebunden. Fehlt eine Erweiterungsmöglichkeit, erst über Middleware, Tools,
  Subagents oder Backends lösen, bevor jemand den Upstream-Code anfasst.
- Keine privaten (`_`-präfixierten) Module oder Symbole aus `deepagents` importieren.
- Agent-Bausteine von Deep Agents wiederverwenden statt neu bauen: `create_deep_agent`,
  Filesystem-Backends, Subagents, Memory, Skills, Human-in-the-loop.
- Neue Abhängigkeiten nur mit Begründung hinzufügen.
- Modell-IDs nie aus dem Gedächtnis schreiben, sondern in der offiziellen Doku des Anbieters prüfen.
  Als Modell läuft für den Anfang Claude.
- Keine Secrets oder Kundendaten committen. Konfiguration über `.env` (liegt nicht im Repo),
  Vorlage in `.env.example`.
- Datenschutz: Das Team sitzt in der EU. Personenbezogene Daten nur speichern, wo nötig, und
  Hosting- sowie Modell-Entscheidungen mit DSGVO im Blick treffen.

## Agents: Aufbau wie in Deep Agents

Die Agents im Backend sind echte Deep Agents (`create_deep_agent` aus `libs/deepagents`, per
Pfad eingebunden). Jede Agent-Vorlage ist ein Ordner im Format der Repo-Beispiele
(`examples/deploy-gtm-agent`, `examples/content-builder-agent`):

```text
apps/api/agents/<vorlage>/
  AGENTS.md                  Anweisungen und Gedächtnis (MemoryMiddleware, immer im Prompt)
  agent.json                 Beschreibung, Tools, optional model_id, UI-Texte
  skills/<name>/SKILL.md     Arbeitsabläufe, bei Bedarf geladen (SkillsMiddleware)
  subagents/<name>/          AGENTS.md + agent.json je Subagent (task-Tool)
```

- `apps/api/team.toml` ordnet jedem Teammitglied einen Agent mit Vorlage zu.
- Beim ersten Einsatz wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dieser
  Ordner ist das `FilesystemBackend` des Agents, dort pflegt er sein `AGENTS.md` selbst.
- Gesprächsverlauf über einen LangGraph-Checkpointer (`AsyncSqliteSaver`), Thread-ID pro Chat.
- Neue Fähigkeiten zuerst als Skill oder Subagent im Ordner abbilden, erst dann als Code.

## Tools per MCP

- Apps werden **nur per MCP** angebunden, nicht über eigene API-Integrationen. Der Nutzer gibt die
  Adresse eines Remote-MCP-Servers ein (oder wählt eine Kachel im Katalog) und wird direkt zur
  Anmeldung der App weitergeleitet (OAuth 2.1 mit PKCE, dynamischer Client-Registrierung und
  Refresh-Token, siehe `harness_api/oauth.py`). Server ohne Anmeldung werden direkt verbunden.
- `apps/api/mcp_catalog.json` ist der Katalog gängiger Apps (Name, Beschreibung, MCP-Adresse,
  Domain für das Logo). Neue Apps werden dort eingetragen, nicht im Code. Logos lädt das Backend
  einmal von der Domain der App und speichert sie unter `~/.marketing-harness/icons/`.
- Verbindungen gelten **pro Agent** und liegen lokal in `harness.sqlite`.
- Zugangsdaten landen nie im Agent-Ordner: Die CLI bekommt eine eigene Config-Datei unter
  `~/.marketing-harness/private/` (`--mcp-config`, `--strict-mcp-config`), Deep Agents lädt die Tools
  über `langchain-mcp-adapters` (`MultiServerMCPClient`).
- `HARNESS_PUBLIC_URL` muss auf das Backend zeigen, sonst passt die Rücksprungadresse der Anmeldung
  nicht.

## Agent-Engine

Die Harness spricht Agents über eine schmale Schnittstelle an (`AgentEngine`: Nachricht senden,
Antwort streamen). Gewählt wird über `AGENT_ENGINE`:

1. **`claude_cli` (Standard für den Anfang):** Claude-Code-CLI mit dem Abo des Entwicklers. Sie
   nutzt denselben Agent-Ordner: `AGENTS.md` und die Skill-Liste kommen per
   `--append-system-prompt` in den Prompt, `subagents/` per `--agents`. Die CLI wird unverändert
   genutzt und meldet sich über den normalen Claude-Login an. **Nur für eine Person.** Laut
   [Anthropics Regeln](https://code.claude.com/docs/en/legal-and-compliance) darf ein Produkt für
   andere nicht über ein persönliches Abo laufen, und Abo-Logins dürfen nicht in Drittsoftware wie
   LangChain-Adaptern verwendet werden.
2. **`deepagents` (für das Team):** `create_deep_agent` mit API-Schlüssel aus der Claude Console,
   Modell über `AGENT_MODEL` (z. B. `anthropic:claude-sonnet-5-5`).

Zusätzlich kann man **je Agent** in den Einstellungen (oder im Composer) einen Anbieter und ein
Modell wählen (`agent_models` in `harness.sqlite`). Neben Claude gibt es zwei weitere CLI-Engines,
ebenfalls unverändert genutzt und **nur für eine Person**:

- **`codex` (ChatGPT-Abo):** `codex exec --json`, Anmeldung per `codex login`. Prompt und Skills per
  `-c developer_instructions`, MCP per `-c mcp_servers.*`, Tokens nur über Umgebungsvariablen.
- **`opencode` (OpenCode Go):** `opencode run --format json`, Anmeldung in OpenCode. Konfiguration
  inklusive MCP über `OPENCODE_CONFIG_CONTENT`.

Die Nachricht geht bei Codex und OpenCode über stdin, nie über die Kommandozeile (unter Windows
werden npm-Wrapper aufgelöst, damit kein Text durch `cmd.exe` läuft). Modell-Listen kommen live aus
den CLIs (`codex debug models`, `opencode models opencode-go`), für Claude die dokumentierten
Aliase. Wechselt ein Chat das Modell, startet eine neue Sitzung mit dem bisherigen Verlauf.

UI und API dürfen nichts voraussetzen, was nur eine der Engines kann.

## Geplante Struktur

```text
apps/
  api/        Python-Backend: FastAPI, Deep-Agents-Engine, Agent-Vorlagen in agents/
  web/        Frontend: Next.js (TypeScript), Tailwind
```

Die Struktur ist ein Vorschlag aus der Planungsphase. Wenn sie sich ändert, diese Datei anpassen.

### Backend (`apps/api`)

- Python 3.12, Paketverwaltung mit `uv`, Linting mit `ruff`, Tests mit `pytest`.
- Pro Mitarbeiter ein Agent (siehe oben), anfangs ohne Login.
- Chatliste und angezeigte Nachrichten liegen in SQLite (`harness.sqlite`), der Zustand des Agents
  im Checkpointer (`checkpoints.sqlite`). Memory ist immer pro Agent getrennt.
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
