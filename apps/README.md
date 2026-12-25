# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Eigener Code liegt nur unter `apps/`; `libs/` und `examples/` stammen aus Deep Agents und bleiben unverändert.

Die App läuft vorerst nur lokal. Die täglichen Routinen (Dreaming 03:00, Kurator 04:00, Heartbeat
08:00) laufen deshalb nur, solange das Backend auf deinem PC gestartet ist.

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

- `apps/api/agents/<vorlage>/instructions.md`: Anweisungen (für den Agent schreibgeschützt)
- `apps/api/agents/<vorlage>/skills/<name>/SKILL.md`: Arbeitsabläufe
- `apps/api/agents/<vorlage>/subagents/<name>/`: Subagents (z. B. `web-recherche`)
- `apps/api/team.toml`: wer welchen Agent mit welcher Vorlage hat

Beim ersten Chat wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dort liegen die
Anweisungen in `instructions.md` (schreibgeschützt); was der Agent über dich gelernt hat, steht in
`memories/user/AGENTS.md` im selben Ordner. Wenn du eine Vorlage änderst, lösche diesen
Ordner, damit er neu kopiert wird.

## Neuer Bot

Oben in der Sidebar legt „Neuer Bot“ einen eigenen Agenten an:

1. Beschreiben, was er tun soll (mindestens 20 Zeichen oder einen Beispiel-Vorschlag antippen).
2. Rückfragen beantworten; leere Felder bedeuten, dass die KI sinnvolle Annahmen trifft.
3. Entwurf prüfen und bearbeiten (Name, Kurzbeschreibung, Farbe, Modell, `instructions.md`), dann
   „Bot erstellen“.

Fragen und Entwurf erzeugt `deepseek-v4.1-flash` (änderbar über `HARNESS_BUILDER_MODEL` in
`apps/api/.env`). Beim Erstellen entsteht `~/.marketing-harness/agents/<id>/` mit `instructions.md`,
`agent.json`, leerem `skills/` und Gedächtnis-Dateien; die Liste steht in
`~/.marketing-harness/custom_agents.json`. Im Agent-Fenster unter „Allgemein“ löscht
„Bot löschen“ den Bot samt Chats und Dateien. Agents aus `team.toml` sind davor geschützt.

## Wissen

Oben in der Sidebar öffnet „Wissen“ das gemeinsame Unternehmenswissen für alle Agents:

- **Regeln:** feste Vorgaben für jedes Gespräch, gespeichert in
  `~/.marketing-harness/wissen/organization_memory.md`. Agents können sie nur lesen.
- **Dokumente:** PDF, DOCX, TXT und MD bis 20 MB hochladen. Das Original und der extrahierte Text
  liegen unter `~/.marketing-harness/wissen/dokumente/`, die Übersicht in `wissen/index.json`.
  Agents durchsuchen die Dokumente mit `grep`/`glob` und können sie lesen, aber nicht ändern.
- **Markenprofil:** Aus den Dokumenten werden Farben (HEX, RGB, CMYK) und Schriften erkannt und
  unter `~/.marketing-harness/wissen/markenprofil.json` sowie `markenprofil.md` gespeichert.
  Die Übersicht zeigt Farbkarten und Schriftmuster; „Neu auslesen“ aktualisiert das Profil,
  ebenso jeder Upload und jedes Löschen. Jeder Agent liest `markenprofil.md` als Gedächtnis.

Jeder Agent liest zusätzlich die Unternehmensregeln und alle Dokumente unter `/wissen/` sowie sein
eigenes Gedächtnis unter `/memories/user/AGENTS.md`. Das Gedächtnis eines Agents setzt du in den
Einstellungen unter „Daten“ zurück.

## Ziele

„Ziele“ in der Sidebar zeigt, woran die Bots arbeiten. Oben steht, was deine Antwort braucht,
darunter was läuft und was abgeschlossen ist. Der Reiter „Ziele“ im Agent-Fenster zeigt dasselbe
für einen Bot.

- **Neues Ziel:** In einem Satz beschreiben. Die KI fragt bei Bedarf nach und macht einen Vorschlag,
  den du prüfst und speicherst.
- **Antworten:** Hat der Bot eine Frage, antwortest du direkt am Ziel. Er macht danach sofort weiter.
- **Jetzt daran arbeiten:** startet den Bot sofort für dieses eine Ziel. Der tägliche Lauf um 08:00
  findet trotzdem statt.
- **Notizen zum Projekt:** Während der Arbeit hält der Bot Stand und Entscheidungen im Buffer des
  Projekts fest (`memories/user/projects/<ziel>.md`). Nachts pflegt er sie ins Ziel ein. Sein
  allgemeines Gedächtnis (`AGENTS.md`) enthält nur, was unabhängig von Projekten gilt. Gibt es zu
  einem Projekt noch kein Ziel, fragt der Bot, ob er eines anlegen soll.
- **Offene Freigabe:** Wartet im Heartbeat-Chat noch eine Freigabe-Karte, entscheidest du zuerst
  darüber. Deine Antwort bleibt gespeichert.

## Tools anbinden

Unten links neben deinem Namen öffnet „Apps verbinden" den Katalog für den gewählten Agent.
Gib die MCP-Adresse einer App ein (z. B. `https://mcp.notion.com/mcp`) oder klick auf eine Kachel.
Danach öffnet sich das Anmeldefenster der App; nach dem Login ist sie für diesen Agent verbunden.
Läuft das Backend nicht auf Port 8000, setz in `apps/api/.env` zusätzlich
`HARNESS_PUBLIC_URL=http://localhost:<port>`. Den Katalog erweiterst du in
`apps/api/mcp_catalog.json`.

Bilder und Videos, die ein Agent über Tools erzeugt, erscheinen direkt im Chat und werden in seiner Bibliothek unter `generated/` gespeichert. Treffer einer Suche und Vorschaubilder vorhandener Dateien, zum Beispiel aus Canva, werden nicht gespeichert.

### Freigaben

Bevor ein Agent in einer verbundenen App etwas sendet, veröffentlicht, anlegt, ändert, löscht oder
ausgibt, hält er an und zeigt im Chat eine Karte mit allen Angaben. Die Aktion läuft erst, wenn du
sie erlaubst. Offene Karten zählt „Freigaben“ in der Sidebar, auch die aus täglichen Routinen.

- **Ohne Karte** laufen Tools, die der MCP-Server als nur lesend markiert (`readOnlyHint`), sowie die
  Tools, die in `mcp_catalog.json` unter `no_approval` stehen (derzeit nur die Bilderzeugung von
  Magnific). Fehlt die Markierung, fragt der Agent vorsichtshalber.
- **Immer** erlaubt genau diese Aktion für genau diesen Agent dauerhaft. Die Liste steht unter „Apps
  verbinden“ bei der jeweiligen App; ein Klick auf den Eintrag lässt den Agent wieder nachfragen.
  Beim Trennen der App wird sie gelöscht.
- **Neue Nachricht statt Entscheidung:** Offene Karten verfallen, nichts davon wird ausgeführt.
- **Gruppenchats und Fragen zwischen Bots** haben keine Karten. Dort stehen nur Tools ohne Karte und
  dauerhaft erlaubte Aktionen zur Verfügung.

## Modelle und Einstellungen

Ein Klick auf deinen Namen unten links öffnet die Einstellungen. Unter „Modelle" siehst du den
Anbieter OpenCode und wählst je Agent ein Modell. Wechseln geht auch direkt im Eingabefeld.
Neben dem Modell stellst du je Agent den Denkaufwand ein (z. B. Niedrig bis Maximal), sofern das Modell ihn unterstützt.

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
