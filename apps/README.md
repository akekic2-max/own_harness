# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Ziele, Regeln und Aufbau stehen in der [`CLAUDE.md`](../CLAUDE.md) im Hauptordner.

## Voraussetzungen

- [Claude Code](https://code.claude.com/docs) installiert und mit deinem Claude-Konto angemeldet
  (einmal `claude` im Terminal starten und anmelden)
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

## Agents anpassen

- Welche Agents es gibt, steht in `apps/api/agents.toml` (ein Eintrag pro Person).
- Rolle, Beschreibung und Vorschläge jeder Vorlage stehen in `apps/api/harness_api/templates/`.
- Jeder Agent hat einen eigenen Arbeitsordner unter `~/.marketing-harness/agents/<id>/`.
  Die `CLAUDE.md` darin sind seine Notizen; der Agent ergänzt sie selbst.

## Wichtig

Die Claude-Code-CLI läuft mit deinem persönlichen Abo. Das ist nur für deine eigenen Tests
gedacht. Bevor andere das Tool nutzen, stellen wir auf Deep Agents mit API-Schlüssel um.

## Tests

```bash
cd apps/api && uv run pytest && uv run ruff check .
cd apps/web && npm run lint
```
