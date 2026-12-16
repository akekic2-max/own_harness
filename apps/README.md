# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Ziele, Regeln und Aufbau stehen in der [`CLAUDE.md`](../CLAUDE.md) im Hauptordner.

## Voraussetzungen

- Ein API-Schlüssel aus der [Claude Console](https://platform.claude.com/) für die Deep-Agents-Engine
  (oder, nur zum Ausprobieren, `AGENT_ENGINE=claude_cli` mit angemeldeter Claude-Code-CLI)
- Python 3.12 oder neuer und [uv](https://docs.astral.sh/uv/)
- Node.js 20 oder neuer

## Starten

Zwei Terminals:

```bash
# 1. Backend
cd apps/api
cp .env.example .env        # ANTHROPIC_API_KEY eintragen
uv sync
uv run --env-file .env harness-api      # läuft auf http://localhost:8000
```

```bash
# 2. Oberfläche
cd apps/web
npm install
npm run dev                 # öffnen: http://localhost:3000
```

## Agents anpassen

Jeder Agent ist ein Deep-Agents-Ordner wie in `examples/deploy-gtm-agent`:

- `apps/api/agents/<vorlage>/AGENTS.md`: Anweisungen und Gedächtnis
- `apps/api/agents/<vorlage>/skills/<name>/SKILL.md`: Arbeitsabläufe
- `apps/api/agents/<vorlage>/subagents/<name>/`: Subagents (z. B. `web-recherche`)
- `apps/api/team.toml`: wer welchen Agent mit welcher Vorlage hat

Beim ersten Chat wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dort lernt
der Agent dazu. Wenn du eine Vorlage änderst, lösche diesen Ordner, damit er neu kopiert wird.

## Wichtig

Die Ausweich-Engine `claude_cli` läuft mit deinem persönlichen Claude-Login und ist nur für deine
eigenen Tests gedacht. Fürs Team läuft die Harness mit Deep Agents und API-Schlüssel.

## Tests

```bash
cd apps/api && uv run pytest && uv run ruff check .
cd apps/web && npm run lint
```
