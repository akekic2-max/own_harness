# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Ziele, Regeln und Aufbau stehen in der [`CLAUDE.md`](../CLAUDE.md) im Hauptordner.

## Voraussetzungen

- Ein API-Schlüssel für die OpenCode-API (`OPENCODE_API_KEY` in `apps/api/.env`; OpenCode Go oder
  OpenCode Console, siehe `.env.example`)
- Python 3.12 oder neuer und [uv](https://docs.astral.sh/uv/)
- Node.js 20 oder neuer

## Starten

Zwei Terminals:

```bash
# 1. Backend
cd apps/api
cp .env.example .env        # OPENCODE_API_KEY eintragen
uv sync
uv run --env-file .env harness-api      # läuft auf http://localhost:8000
```

```bash
# 2. Oberfläche
cd apps/web
npm install
npm run dev                 # öffnen: http://localhost:3000
```

Läuft auf Port 8000 schon ein anderes Programm, setze in `apps/api/.env` z. B. `HARNESS_PORT=8010`
und lege `apps/web/.env.local` mit `NEXT_PUBLIC_API_URL=http://localhost:8010` an.
Unter Windows heißt der npm-Befehl in der PowerShell gegebenenfalls `npm.cmd run dev`.

## Agents anpassen

Jeder Agent ist ein Deep-Agents-Ordner wie in `examples/deploy-gtm-agent`:

- `apps/api/agents/<vorlage>/AGENTS.md`: Anweisungen (für den Agent schreibgeschützt)
- `apps/api/agents/<vorlage>/skills/<name>/SKILL.md`: Arbeitsabläufe
- `apps/api/agents/<vorlage>/subagents/<name>/`: Subagents (z. B. `web-recherche`)
- `apps/api/team.toml`: wer welchen Agent mit welcher Vorlage hat

Beim ersten Chat wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dort liegen die
Anweisungen in `AGENTS.md` (schreibgeschützt) und das Gedächtnis des Agents in
`memories/gelernt.md`, das er selbst ergänzt. Wenn du eine Vorlage änderst, lösche diesen Ordner,
damit er neu kopiert wird.

## Tools anbinden

Unten links neben deinem Namen öffnet „Apps verbinden" den Katalog für den gewählten Agent.
Gib die MCP-Adresse einer App ein (z. B. `https://mcp.notion.com/mcp`) oder klick auf eine Kachel.
Danach öffnet sich das Anmeldefenster der App; nach dem Login ist sie für diesen Agent verbunden.
Läuft das Backend nicht auf Port 8000, setz in `apps/api/.env` zusätzlich
`HARNESS_PUBLIC_URL=http://localhost:<port>`. Den Katalog erweiterst du in
`apps/api/mcp_catalog.json`.

## Modelle und Einstellungen

Ein Klick auf deinen Namen unten links öffnet die Einstellungen. Unter „Modelle" siehst du den
Anbieter OpenCode und wählst je Agent ein Modell. Wechseln geht auch direkt im Eingabefeld.

Die Modelle kommen über die OpenCode-API: Trag `OPENCODE_API_KEY` in `apps/api/.env` ein (Vorlage:
`.env.example`). `AGENT_MODEL` bestimmt das Standardmodell, `OPENCODE_BASE_URL` die API-Adresse
(OpenCode Go oder OpenCode Console). Nach dem Eintragen das Backend neu starten und in den
Einstellungen auf „Erneut prüfen" klicken. Unter „Darstellung" stellst du Design, Schriftgröße,
Chatbreite und die Sendetaste ein, unter „Daten" löschst du Chats oder setzt das Gedächtnis eines
Agents zurück.

## Wichtig

Alle Agents laufen auf Deep Agents (`create_deep_agent`) und rufen Modelle über die
OpenAI-kompatible OpenCode-API mit `OPENCODE_API_KEY` auf. Der Schlüssel steht nur in
`apps/api/.env` (nicht im Repo). Frühere Claude-, Codex- und OpenCode-CLI-Engines gibt es nicht
mehr; die Agent-Ordner bleiben unverändert.

## Tests

```bash
cd apps/api && uv run pytest && uv run ruff check .
cd apps/web && npm run lint
```
