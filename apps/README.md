# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Ziele, Regeln und Aufbau stehen in der [`CLAUDE.md`](../CLAUDE.md) im Hauptordner.

## Voraussetzungen

- [Claude Code](https://code.claude.com/docs) installiert und mit deinem Claude-Abo angemeldet
  (einmal `claude` im Terminal starten und anmelden). Das ist die Standard-Engine.
- Später fürs Team: ein API-Schlüssel aus der [Claude Console](https://platform.claude.com/) und
  `AGENT_ENGINE=deepagents`
- Python 3.12 oder neuer und [uv](https://docs.astral.sh/uv/)
- Node.js 20 oder neuer

## Starten

Zwei Terminals:

```bash
# 1. Backend
cd apps/api
cp .env.example .env        # optional anpassen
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

- `apps/api/agents/<vorlage>/AGENTS.md`: Anweisungen und Gedächtnis
- `apps/api/agents/<vorlage>/skills/<name>/SKILL.md`: Arbeitsabläufe
- `apps/api/agents/<vorlage>/subagents/<name>/`: Subagents (z. B. `web-recherche`)
- `apps/api/team.toml`: wer welchen Agent mit welcher Vorlage hat

Beim ersten Chat wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dort lernt
der Agent dazu. Wenn du eine Vorlage änderst, lösche diesen Ordner, damit er neu kopiert wird.

## Tools anbinden

Unten links neben deinem Namen öffnet „Apps verbinden" den Katalog für den gewählten Agent.
Gib die MCP-Adresse einer App ein (z. B. `https://mcp.notion.com/mcp`) oder klick auf eine Kachel.
Danach öffnet sich das Anmeldefenster der App; nach dem Login ist sie für diesen Agent verbunden.
Läuft das Backend nicht auf Port 8000, setz in `apps/api/.env` zusätzlich
`HARNESS_PUBLIC_URL=http://localhost:<port>`. Den Katalog erweiterst du in
`apps/api/mcp_catalog.json`.

## Modelle und Einstellungen

Ein Klick auf deinen Namen unten links öffnet die Einstellungen. Unter „Modelle" siehst du, welche
Anbieter angemeldet sind, und wählst je Agent ein Modell. Wechseln geht auch direkt im Eingabefeld.

- **Claude:** Claude Code installieren, `claude` starten und mit `/login` anmelden.
- **ChatGPT:** `npm install -g @openai/codex`, dann `codex login`.
- **OpenCode Go:** `npm install -g opencode-ai`, dann `opencode auth login` und OpenCode Go
  verbinden.

Nach der Anmeldung in den Einstellungen auf „Erneut prüfen" klicken. Unter „Darstellung" stellst
du Design, Schriftgröße, Chatbreite und die Sendetaste ein, unter „Daten" löschst du Chats oder
setzt das Gedächtnis eines Agents zurück.

## Wichtig

Claude, ChatGPT und OpenCode Go laufen mit deinen persönlichen Abos und sind nur für deine eigenen
Tests gedacht. Bevor andere das Tool nutzen, stellen wir auf `AGENT_ENGINE=deepagents` mit
API-Schlüssel um; die Agent-Ordner bleiben dabei gleich.

## Tests

```bash
cd apps/api && uv run pytest && uv run ruff check .
cd apps/web && npm run lint
```
