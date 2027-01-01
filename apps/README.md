# Marketing Harness

Eine Weboberfläche, in der jedes Teammitglied mit seinem eigenen KI-Agent arbeitet.
Eigener Code liegt nur unter `apps/`; `libs/` und `examples/` stammen aus Deep Agents und bleiben unverändert.

Der Agent (Backend) und die Oberfläche sind zwei getrennte Programme. Der Agent läuft entweder auf
deinem eigenen Gerät oder rund um die Uhr auf einem Server, den auch ein ganzes Team nutzen kann. Die
täglichen Routinen (Dreaming 03:00, Kurator 04:00, Heartbeat 08:00) laufen nur, solange der Agent
läuft.

Du brauchst nur dein ChatGPT-Abo, dein Claude-Abo oder einen API-Schlüssel von OpenCode, Anthropic,
OpenAI oder Google (Gemini). Das verbindest du beim ersten Start in der Oberfläche.

## Auf dem eigenen Gerät installieren

Ein Befehl installiert Agent und Oberfläche samt Python und Node.js, startet beides und öffnet die
Oberfläche als eigene App. Das dauert ein paar Minuten und braucht keine Adminrechte.

**Windows** (PowerShell oder Eingabeaufforderung):

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.ps1 | iex"
```

**Mac und Linux** (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.sh | sh
```

**Linux, einmalig:** Ubuntu ab 24.04 und manche andere Systeme sperren den Schutz, mit dem die App
Webseiten vom Rest des Geräts trennt. Dann öffnet sich die Harness im Browser. Diese Freigabe für das eigene
Fenster braucht dein Admin-Passwort:

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/desktop/allow-linux.sh | sh
```

Danach läuft die Harness unter http://localhost:3000 und startet bei jeder Anmeldung am Gerät von
selbst im Hintergrund.

Laufen deine Bots schon auf einem anderen Gerät, nimm stattdessen [Nur die App](#nur-die-app).

- **Öffnen:** über „Marketing Harness“, unter Windows im Startmenü oder auf dem Desktop, am Mac im
  Launchpad oder über Spotlight, unter Linux im Programmmenü. Am Mac liegt die App im Ordner „Programme“
  deines Benutzers und lässt sich ins Dock ziehen. Das Fenster
  ist ein eigenes Programm (`apps/desktop/`, mit Electron), denn Edge und Chrome können ihren Balken
  oben nicht weglassen. Die kleinen Fensterknöpfe oben rechts zeichnet es selbst (`windowButtons.cjs`), am Mac
  bleiben die gewohnten oben links.
  Schließt du es, arbeitet der Agent weiter. Ist die Harness beendet, startet das Symbol sie wieder.
- **Aktualisieren:** in den Einstellungen unter „Updates“. Dort suchst du nach einer neuen Version auf
  `main` und installierst sie. Die neue Version entsteht neben der laufenden, davor werden die Daten gesichert.
  Läuft sie, schließt sich das Fenster der App und öffnet sich mit ihr wieder (`apps/desktop/newVersion.js`).
  Eine laufende Antwort wartet es ab, angefangene Nachrichten bleiben erhalten. Startet die neue Version
  nicht, läuft die bisherige weiter. Der Installationsbefehl aktualisiert ebenfalls und repariert eine
  kaputte Installation. Wer am Mac oder unter Linux von einer Version ohne eigene App kommt, führt ihn
  einmal aus.
- **Beenden und starten:** `~/.marketing-harness-app/harness stop` und `start`, unter Windows
  `%USERPROFILE%\.marketing-harness-app\harness.cmd stop` und `start`.
- **Entfernen:** denselben Befehl mit `uninstall`, danach den Ordner `.marketing-harness-app` löschen.
  Bots und Chats liegen getrennt davon in `.marketing-harness` und bleiben.
- **Einstellungen:** Was sonst in `apps/api/.env` steht, kommt in
  `.marketing-harness-app/settings.env`. Ist ein Port belegt, setze dort oder vor dem Befehl
  `HARNESS_PORT` (Agent, sonst 8000) oder `HARNESS_WEB_PORT` (Oberfläche, sonst 3000). Danach den
  Installationsbefehl neu ausführen.
- **Fehlersuche:** Protokolle in `.marketing-harness-app/logs`, Sicherungen in `backups`. Die
  Sicherungen enthalten Schlüssel, gib sie nicht weiter.

**Mac ohne Apple-Konto:** Die App entsteht bei der Installation auf dem Gerät selbst
(`apps/device/harness_device/mac_app.py`). Darum öffnet macOS sie ohne Warnung. Wer sie stattdessen als Datei
weitergibt, bräuchte ein bezahltes Entwicklerkonto bei Apple, sonst blockiert macOS sie beim Empfänger.

Wie das funktioniert: `apps/device/` lädt eine Version, baut sie und hält Agent und Oberfläche als
„Wächter“ am Laufen.

## Nur die App

Die Bots laufen auf einem Gerät, das an bleibt, etwa einem Server oder einem Linux-PC. Auf jedem weiteren PC
reicht dann das Fenster, ohne eigenen Agent und ohne etwas im Hintergrund. Teammitglieder bekommen es über
[ihren Einladungslink](#team). Für einen weiteren eigenen PC:

1. Installiere [Tailscale](https://tailscale.com/download) auf beiden Geräten und melde dich mit demselben Konto an.
   Läuft unter Linux dort der Agent, braucht Tailscale einmal `sudo tailscale set --operator=$USER`.
2. Öffne am Gerät mit den Bots „Einstellungen“ → „Geräte“ und klick auf „Code anzeigen“. Dort stehen die Adresse
   (`https://…:8443`) und ein kurzer Code, der zehn Minuten und einmal gilt. Ist https in deinem Tailscale-Netz
   noch aus, steht dort ein Link zum Einschalten. Ein Server ohne Bildschirm zeigt Adresse und Zugangscode am Ende
   seines Installationsbefehls.
3. Trag die Adresse im Befehl ein und führ ihn auf dem neuen PC aus. Danach fragt die App nach dem Code.

**Windows** (PowerShell):

```powershell
$env:HARNESS_SERVER='https://ADRESSE:8443'; powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.ps1 | iex"
```

**Mac und Linux** (Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install-device.sh | HARNESS_SERVER='https://ADRESSE:8443' sh
```

Geht unter Linux kein Fenster auf, zeigt der Befehl, wie du es
[einmal freigibst](#auf-dem-eigenen-gerät-installieren).

Die Oberfläche kommt vom Server und ist immer so neu wie er. Das Fenster selbst erneuert derselbe Befehl, auch ohne
Adresse. Entfernen geht wie oben mit `uninstall`. Läuft auf dem PC schon eine eigene Harness, bleibt sie, und du
nimmst den Server dort über „PC hinzufügen“ auf.

## Handy-App

Die Bots laufen auf einem Gerät, das an bleibt: auf einem Server, einem kleinen VPS oder deinem PC. Das Handy
greift über [Tailscale](https://tailscale.com) auf sie zu, im offenen Internet steht nichts.

1. Installiere Tailscale auf dem Handy und auf dem Gerät mit den Bots und melde dich überall mit demselben Konto
   an.
2. Öffne am Computer „Einstellungen“ → „Handy“ und tippe auf „Handy verbinden“. Ist https in deinem
   Tailscale-Netz noch aus, steht dort ein Link zum Einschalten. Unter Linux braucht Tailscale vorher einmal
   `sudo tailscale set --operator=$USER`.
3. Scanne den QR-Code mit der Kamera und lege die Seite über das Menü zum Teilen auf den Home-Bildschirm. Auf
   dem iPhone fragt die App dann noch einmal nach dem Zugangscode. Den kopierst du vorher unter
   „Einstellungen“ → „Handy“.
4. Schalte in der App unter „Einstellungen“ → „Mitteilungen“ die Mitteilungen ein. Für einzelne Bots gehen sie
   im Fenster des Bots aus.

Geht ein Handy verloren, sperrt „Neuer Zugangscode“ am selben Ort es aus. Auf einem Server gilt das
für alle anderen Geräte der Person, du verbindest sie danach neu. Kommst du dort gar nicht mehr hinein, trage in
`/etc/marketing-harness.env` bei `HARNESS_ACCESS_CODE` einen neuen Code ein und starte den Dienst neu mit
`sudo systemctl restart marketing-harness`.

Wie das funktioniert: `tailscale serve` stellt Oberfläche und Agent unter einer https-Adresse mit dem Port 8443
bereit (`harness_api/phone.py`). Was von dort kommt, braucht immer einen Zugangscode
(`harness_api/access.py`). Antworten laufen im Agent weiter, auch wenn das Handy ausgeht
(`harness_api/running_answers.py`).

## Zwischen mehreren PCs wechseln

Auf jedem PC laufen eigene Bots. Unten links am Namen wählst du, mit welchen du arbeitest. Tabs und angefangene
Nachrichten bleiben je PC getrennt.

1. Installiere die Harness und [Tailscale](https://tailscale.com) auf beiden PCs und melde dich bei Tailscale mit
   demselben Konto an. Unter Linux braucht Tailscale vorher einmal `sudo tailscale set --operator=$USER`.
2. Öffne am PC mit den Bots „Einstellungen“ → „Geräte“ und klick auf „Code anzeigen“. Ist https in deinem
   Tailscale-Netz noch aus, steht dort ein Link zum Einschalten.
3. Klick am anderen PC unten links auf deinen Namen, dann auf „PC hinzufügen“, und tippe den Code ein.

Der kurze Code gilt zehn Minuten und nur einmal. „Neuer Zugangscode“ unter „Handy“ sperrt auch verbundene PCs
aus. Die Oberfläche muss auf beiden PCs denselben Port nutzen (`HARNESS_WEB_PORT`, sonst 3000), sonst lehnt der
andere Agent sie ab. Ein Server lässt sich unter „Adresse selbst eingeben“ hinzufügen.

Wie das funktioniert: `harness_api/nearby.py` sucht im Tailscale-Netz, `pairing.py` tauscht den kurzen Code gegen
den Zugangscode, die Oberfläche merkt sich die PCs (`web/lib/pcs.ts`).

## Aus dem Projektordner starten

Zum Entwickeln. Du brauchst Python 3.12 oder neuer, [uv](https://docs.astral.sh/uv/) und Node.js 20
oder neuer. Eine installierte Harness beendest du vorher, sonst sind die Ports belegt.

Zwei Terminals:

```bash
# 1. Backend
cd apps/api
cp .env.example .env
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

Beim ersten Start begrüßt die Oberfläche, fragt, wo der Agent läuft, und führt durch die Einrichtung: Abo
oder Schlüssel, eigener Bot, Apps.
Am Ende steht der fertige Bot, auf Wunsch mit einer kurzen Tour. Unter „Einstellungen“ →
„Darstellung“ lässt sie sich jederzeit starten.
Danach kommt die Einrichtung nicht wieder, auch nicht in einem neuen Fenster. Für einen Agent auf einem
Server gibt man dort nur noch einmal Adresse und Zugangscode ein.

**Dein Name:** Auf dem eigenen Gerät fragt die Einrichtung danach, auf einem Server das Skript. Die Bots
sprechen dich damit an, und er geht mit jeder Anfrage an den gewählten KI-Anbieter. Ändern lässt er sich
unter „Einstellungen“ → „Profil“. Mitgeliefert wird kein Name.

## Auf einem Server installieren

Du brauchst einen Server mit Ubuntu oder Debian (4 GB Arbeitsspeicher reichen für den Anfang) und ein
[Tailscale](https://tailscale.com)-Netz. Auf dem Server:

```bash
curl -fsSL https://raw.githubusercontent.com/akekic2-max/own_harness/main/apps/install.sh | sudo bash
```

Das Skript fragt nach deinem Namen, meldet den Server bei Tailscale an und zeigt am Ende Adresse und
Zugangscode. Beides trägst du in der Oberfläche unter „Auf einem Server“ ein. Auf deinem PC muss
Tailscale ebenfalls laufen.

- **Handy:** Das Skript richtet auch die Adresse fürs Handy ein, siehe [Handy-App](#handy-app). Ist https in
  deinem Tailscale-Netz noch aus, zeigt es einen Link zum Einschalten. Danach führst du den Befehl noch einmal
  aus.
- **Dauerbetrieb:** Der Agent startet nach einem Absturz oder Neustart von selbst wieder. Er ist nur
  über Tailscale erreichbar, nicht über das offene Internet.
- **Aktualisieren:** als Admin in den Einstellungen unter „Updates“ oder denselben Befehl noch einmal
  ausführen. Daten und Zugangscodes bleiben. Server, die vor dem Update-Knopf eingerichtet wurden,
  brauchen den Befehl einmal.
- **Sicherung:** täglich um 02:00 (Serverzeit) nach `/var/backups/marketing-harness`, die letzten sieben
  bleiben. Sie liegen auf demselben Server; kopier sie ab und zu woanders hin. Sie enthalten Schlüssel
  und App-Anmeldungen.
- **Fehlersuche:** `sudo journalctl -u marketing-harness -n 50`

### Vom PC auf den Server umziehen

1. Backend auf dem PC beenden und nicht wieder starten, sonst laufen die Routinen doppelt. Bei einer
   installierten Harness: `HARNESS_ROUTINES=off` in `settings.env` eintragen, dann `stop` und `start`.
2. Auf dem PC in `apps/api`: `uv run --env-file .env harness-backup umzug.tar.gz`. Bei einer
   installierten Harness liegt nach jedem Update eine Sicherung in `.marketing-harness-app/backups`;
   der Installationsbefehl legt auch eine frische an.
3. Datei auf den Server kopieren: `scp umzug.tar.gz <benutzer>@<adresse>:`
4. Auf dem Server: `sudo bash /opt/marketing-harness/apps/restore.sh umzug.tar.gz`

Vorhandene Daten auf dem Server werden dabei aufgehoben, nicht überschrieben. Einen Schlüssel, der nur
in der `.env` auf dem PC steht, trägst du auf dem Server neu ein.

## Team

Auf einem Server können mehrere Personen arbeiten. Wer ihn einrichtet, ist Admin und lädt in den
Einstellungen unter „Team“ weitere Personen ein, auch über das Menü am Namen → „Person einladen“.

1. **Einmal:** Erstelle in der [Verwaltung von Tailscale](https://login.tailscale.com/admin/machines) beim Server
   über „Share“ einen Link, der mehrmals gilt, und speichere ihn unter „Team“. Er lässt Eingeladene nur zu
   diesem Server.
2. **Je Person:** Name eintragen, „Einladen“, Link schicken. Er gilt einmal und sieben Tage und lässt sich
   zurückziehen.
3. **Die eingeladene Person** öffnet den Link am Computer, meldet sich bei Tailscale an und fügt einen Befehl ein.
   Er installiert nur die App, die Bots laufen auf dem Server. Sie öffnet sich gleich im neuen Workspace.

Die Seite hinter dem Link (`apps/invite`) liegt über GitHub Pages im offenen Internet, weil man ohne Tailscale
noch nicht auf den Server kommt. Adresse und Code stehen hinter `#` und verlassen den Browser nicht. Wer ein
eigenes Repository nutzt, schaltet Pages dort ein und ersetzt in `apps/` überall die Adresse dieses
Repositorys. Hat der Server
keine https-Adresse, zeigt „Einladen“ stattdessen Adresse und Zugangscode zum Abtippen.

- **Privat:** Jede Person sieht nur ihre Bots, Chats, Gruppenchats und Freigaben. Der Admin sieht
  Name und Besitzer aller Bots, aber keine fremden Chats. Der Kurator liest nur die Chats des Admins.
- **Freischalten:** Der Admin kann einen Bot für weitere Personen freischalten. Alle haben eigene Chats,
  teilen sich aber Gedächtnis, Dateien und verbundene Apps des Bots. Ziele können sie mit ihm nur
  vorschlagen. Ändern oder löschen kann ihn
  nur der Besitzer.
- **Weitere Admins:** Unter „Team“ macht ein Admin andere Personen zum Admin. Wer den Server eingerichtet
  hat, bleibt es immer.
- **Gemeinsam:** Ziele, Regeln, Markenprofil, Fachwissen und Dokumente. Dokumente hochladen können alle, den Rest
  ändert der Admin, ebenso den KI-Anbieter.
- **Sperren:** Der Code gilt sofort nicht mehr, Bots und Chats bleiben erhalten. Die täglichen
  Läufe ihrer Bots ruhen bis zu einem neuen Code. Wem ein Bot freigeschaltet ist, kann ihn weiter
  nutzen.

Geprüft werden die Rechte auf dem Server (`harness_api/access.py`), vor jeder Anfrage. Wer was mit einem Ziel
darf, steht in `goal_rights.py`.

## Aufbau des Agents

Der Code liegt in `apps/api/harness_api/`. `main.py` setzt die Teile nur zusammen und startet sie.

- **`*_routes.py`:** die Adressen für die Oberfläche, eine Datei je Thema (etwa Chats, Ziele, Wissen). Sie
  nehmen Anfragen an und geben Antworten zurück, der Ablauf dahinter steht woanders.
- **`conversations.py` und `group_conversations.py`:** der Ablauf einer Antwort im Chat und im
  Gruppenchat. Nur sie wissen, wo gerade geantwortet wird.
- **`bot_turns.py`:** bereitet jede Antwort vor: Modell, Apps, Werkzeuge und welche Bots gefragt werden
  dürfen.
- **`bots.py`:** findet einen Bot mit Name und Ordner. **`shared_documents.py`** hält das Markenprofil aktuell,
  wenn sich Dokumente ändern.
- **`goal_book.py`:** verwaltet alle Ziele der Firma. Nur dieses Modul weiß, wo sie liegen und welche Bots
  daran arbeiten.
  Darin stecken `goal_team.py` (wer arbeitet mit, hat die Person zugestimmt), `goal_schedule.py` (wann geht es
  weiter) und `goal_measure.py` (der Messwert). Diese drei kennen einander nicht.
- **`goal_start.py`:** was beim Auswählen, Starten und Zustimmen passiert.
- **`goal_rights.py`:** wer ein Ziel starten, ändern und für einen Bot zustimmen darf. Soll das anders sein,
  reicht eine Änderung hier.
- **`goal_worker.py`:** lässt Bots von selbst weiterarbeiten, höchstens so oft am Tag wie eingestellt.
  **`goal_briefing.py`** sagt ihnen, was die anderen tun, **`goal_tasks.py`** ist das Werkzeug, mit dem ein Bot
  Arbeit verteilt, **`goal_check.py`** prüft, ob ein gemeldetes Ziel erreicht ist.
- **`engine/`:** die Anbindung an Deep Agents.

## Deep Agents aktuell halten

Die App lädt Deep Agents als fertiges Paket von PyPI, nicht aus der Kopie in `libs/`, die älter
sein kann. Welche Version gilt, steht in `apps/api/pyproject.toml` und `uv.lock`.

- **Automatisch:** Jeden Montag schaut Dependabot nach einer neuen Version und öffnet einen Pull Request
  (`.github/dependabot.yml`). Eine Version muss mindestens drei Tage alt sein (Vorgabe von Dependabot). In einem Fork schaltest du
  Dependabot einmal ein: „Settings“ → „Advanced Security“ → „Dependabot version updates“ → „Enable“.
- **Von Hand:** in `apps/api` `uv add "deepagents>=<version>"` ausführen, dann testen.
- **Auf Geräten und Servern** kommt die neue Version nach dem Merge mit dem nächsten Update der Harness an.

## Agents anpassen

Jeder Agent ist ein Deep-Agents-Ordner wie in `examples/deploy-gtm-agent`:

- `apps/api/agents/<vorlage>/instructions.md`: Anweisungen (für den Agent schreibgeschützt)
- `apps/api/agents/<vorlage>/skills/<name>/SKILL.md`: Arbeitsabläufe
- `apps/api/agents/<vorlage>/subagents/<name>/`: Subagents (z. B. `web-recherche`)
- `apps/api/team.toml`: mit welchen Agents und Vorlagen jede Installation beginnt

Beim ersten Chat wird die Vorlage nach `~/.marketing-harness/agents/<id>/` kopiert. Dort liegen die
Anweisungen in `instructions.md` (schreibgeschützt); was der Agent über dich gelernt hat, steht in
`memories/user/AGENTS.md` im selben Ordner. Wenn du eine Vorlage änderst, lösche diesen
Ordner, damit er neu kopiert wird.

Die Grundregeln für alle Bots (Ziele, Notizen, Firmenwissen) stehen nur einmal, in `BASE_PROMPT` in
`apps/api/harness_api/profiles.py`. Das Bot-Fenster zeigt sie unter den Anweisungen zum Lesen.

### Ablauf aus dem Chat als Skill speichern

Unter der letzten Antwort eines Bots steht „Als Skill speichern“. Die KI liest den Chat und schlägt
Name, Einsatz und Ablauf vor. Du prüfst und änderst den Vorschlag, gespeichert wird erst mit
„Speichern“. Ab der nächsten Nachricht nutzt der Bot den Skill, auch in laufenden Chats.

Der Skill liegt in `~/.marketing-harness/agents/<id>/skills/<name>/SKILL.md`. Im Agent-Fenster unter
„Skills“ ist er mit „Aus einem Chat“ markiert und lässt sich dort löschen. Speichern und löschen kann
nur, wem der Bot gehört.

## Neuer Bot

Der Knopf mit dem Plus oben links und dann „Neuer Bot“ legt einen eigenen Agenten an:

1. Beschreiben, was er tun soll (mindestens 20 Zeichen).
2. Höchstens zwei kurze Rückfragen beantworten; was du überspringst, ergänzt die KI sinnvoll.
3. Entwurf prüfen und bearbeiten (Name, Kurzbeschreibung, Form, Gesicht, Farbe, Anweisungen,
   Modell), dann „Bot erstellen“. Was er tun soll, steht in den Anweisungen unter „Aufgaben“.

Fragen und Entwurf erzeugt bei OpenCode `deepseek-v4.1-flash` (änderbar über `HARNESS_BUILDER_MODEL` in
`apps/api/.env`), bei anderen Anbietern das Standardmodell. Beim Erstellen entsteht `~/.marketing-harness/agents/<id>/` mit `instructions.md`,
`agent.json`, leerem `skills/` und Gedächtnis-Dateien; die Liste steht in
`~/.marketing-harness/custom_agents.json`.

Name und Titel änderst du später im Agent-Fenster unter „Allgemein“ und bestätigst sie mit „Speichern“. Der Titel
ist die Kurzbeschreibung. Bei den mitgelieferten Bots steht er fest.

Der Papierkorb in der Bot-Liste oder „Bot löschen“ im Agent-Fenster unter „Allgemein“ löscht einen Bot
samt Chats, Zielen, Routinen und Dateien. Das geht auch bei den mitgelieferten aus `team.toml`: Welche
gelöscht sind, steht in `~/.marketing-harness/deleted_team_agents.json`, damit sie nach einem Update nicht
zurückkommen. Der letzte Bot bleibt immer.

### Figuren

Jeder Bot hat eine glänzende 3D-Figur in seiner Farbe. Form und Gesicht wählst du beim Anlegen und später im
Agent-Fenster unter „Allgemein“. Ohne Auswahl ergeben sie sich aus seiner ID. Ein eigenes Bild ersetzt
die Figur. Neue Formen, Farben oder Gesichter rendert `uv run scripts/render_figures.py` in `apps/web`.

Arbeitet ein Bot gerade, wirkt er nachdenklich und zeigt drei bewegte Punkte, auch auf einem eigenen Bild.
Sonst ruht er. Das gilt für Chats,
Gruppenchats, Fragen anderer Bots und tägliche Läufe. Bei einem freigeschalteten Bot sehen es alle, die
ihn nutzen dürfen, aber nicht, für wen er arbeitet.

## Tabs

Oben stehen die offenen Chats als Tabs, mit Figur und Name des Bots. Hat ein Bot mehrere Tabs, steht dort
der Titel des Chats. Auch Gruppenchats haben Tabs. Die Zeile ist nur bei den Chats zu sehen, nicht in
anderen Bereichen, bei den Apps oder in den Einstellungen.

- **Knöpfe rechts:** „Bot“ öffnet die Einstellungen des Bots, „Verlauf“ zeigt seine früheren Chats, „Bibliothek“ seine
  Dateien. Im Gruppenchat zeigt „Bots“, wer mitmacht.
- **Öffnen:** „Neuer Chat“ neben den Tabs öffnet einen neuen Chat mit dem gewählten Bot. Was du danach links anklickst,
  erscheint in diesem Tab.
- **Wechseln:** Die Bots arbeiten im Hintergrund weiter, und angefangene Nachrichten bleiben stehen. Ein
  Klick auf einen Bot links führt zu seinem Tab, wenn er schon einen hat.
- **Schließen:** Das Kreuz erscheint beim Drüberfahren. Es schließt nur den Tab, der Chat bleibt im Verlauf.
- **Beim nächsten Start** sind dieselben Tabs wieder da. Angefangene Nachrichten nicht.

## Wissen

Links öffnet „Wissen“ das gemeinsame Unternehmenswissen für alle Agents. Es hat vier
Bereiche:

- **Marke:** Aus den Dokumenten werden Farben (HEX, RGB, CMYK), Schriften, Tonalität und Richtlinien
  erkannt und unter `~/.marketing-harness/wissen/markenprofil.json` sowie `markenprofil.md`
  gespeichert. Alles steht auf einer Seite; „Neu auslesen“ aktualisiert das Profil, ebenso jeder
  Upload und jedes Löschen. Über den Stift passt der Admin jeden Abschnitt selbst an,
  fehlende ergänzt er über die Knöpfe mit dem Plus. Diese Angaben
  liegen in `markenprofil-aenderungen.json` und bleiben beim Neu-Auslesen erhalten; „Wieder aus den
  Dokumenten“ verwirft sie. Jeder Agent liest `markenprofil.md` als Gedächtnis.
- **Regeln:** feste Vorgaben für jedes Gespräch, gespeichert in
  `~/.marketing-harness/wissen/organization_memory.md`. Agents können sie nur lesen. Der Admin ändert
  sie Zeile für Zeile oder, etwa mit Überschriften, als Text.
- **Dokumente:** PDF, DOCX, TXT und MD bis 20 MB hochladen. Das Original und der extrahierte Text
  liegen unter `~/.marketing-harness/wissen/dokumente/`, die Übersicht in `wissen/index.json`.
  Agents durchsuchen die Dokumente mit `grep`/`glob` und können sie lesen, aber nicht ändern.
  Ein Klick auf eine Zeile zeigt den Text, den die Bots lesen. Löschen kann nur der Admin.
- **Gelerntes:** Was aus Chats gelernt wurde, eine Zeile je Thema mit dem Bot, von dem es kommt.
  Aufgeklappt steht dort der Inhalt und für den Admin der Verlauf mit „Rückgängig“. Den Bot nennt der
  Curator in seinem Protokoll als `Bot <Name> (<bot-id>)`; fehlt die Angabe, bleibt er weg. Der Admin
  sieht dort, was den Bots fehlt oder sich widerspricht, und die tägliche Prüfung durch den Curator.

Jeder Agent liest zusätzlich die Unternehmensregeln und alle Dokumente unter `/wissen/` sowie sein
eigenes Gedächtnis unter `/memories/user/AGENTS.md`. Das Gedächtnis eines Agents setzt du in den
Einstellungen unter „Daten“ zurück.

## Workspaces

Jede Person hat auf dem gemeinsamen Server ihren eigenen Workspace mit ihren Bots, Chats, Freigaben und ihrem
Gedächtnis. Das Menü am eigenen Namen unten links zeigt die Workspaces aller, die Zugang haben.

In einem fremden Workspace siehst du die Bots mit Name und Aufgabe und die Ziele, an denen sie mitarbeiten.
Öffnen lässt sich ein Bot nur, wenn er für dich freigegeben ist, und der Chat liegt dann in deinem eigenen
Workspace. Chats, Freigaben und Gedächtnis der anderen zeigt die App nie. Auf dem Handy fehlt das Menü.

## Ziele

„Ziele“ in der Spalte links zeigt, woran die Bots der Firma arbeiten. Ziele gehören der ganzen Firma, alle
Personen sehen sie. Oben steht, was auf dich wartet, darunter was läuft, was vorgeschlagen und was
abgeschlossen ist. Der Reiter „Ziele“ im Agent-Fenster zeigt dasselbe für einen Bot.

- **Neues Ziel:** In einem Satz beschreiben, was besser werden soll. Nennst du nur eine Aufgabe, fragt
  die KI nach dem Zweck. Sie fragt auch sonst bei Bedarf nach und macht einen Vorschlag,
  den du prüfst und speicherst.
- **Vorschlagen und starten:** Jede Person kann ein Ziel vorschlagen. Ein Admin wählt die Bots aus, auf Wunsch
  schlägt die KI passende vor, und startet es. Legt ein Admin das Ziel mit einem eigenen Bot an, muss es
  niemand mehr starten: Der Bot nimmt es in den täglichen Lauf, mit „Jetzt daran arbeiten“ auch sofort.
- **Zustimmen:** Gehört ein Bot jemand anderem, arbeitet er erst mit, wenn diese Person zustimmt. Sie kann ihn
  jederzeit wieder herausnehmen. Freigaben und Fragen gehen immer an die Person, der der Bot gehört.
- **Gemeinsam arbeiten:** Ein Bot koordiniert. Nur er ändert Stand und nächsten Schritt und verteilt
  Aufgaben. Die anderen melden, was sie getan haben. Fällt er aus, übernimmt ein anderer. Fertige Dateien liegen unter „Gemeinsame Ergebnisse“.
  Alle Beteiligten lesen diese Berichte, aber nicht das Gedächtnis oder die Chats der anderen Bots. Fragt ein
  Bot dabei den Bot einer anderen Person, antwortet dieser ohne Apps, Gedächtnis und eigene Dateien.
- **Von selbst weitermachen:** Ein Bot legt fest, wann er weiterarbeitet, höchstens viermal am Tag je Ziel
  (`HARNESS_GOAL_RUNS_PER_DAY`), dazu kommt der tägliche Lauf. Braucht er dich, hält er an und fragt.
- **Prüfung:** Meldet ein Bot ein Ziel als erreicht, vergleicht ein zweites Modell das mit Berichten und Dateien.
  Fehlt etwas, geht die Arbeit weiter. Fällt die Prüfung aus, steht das im Verlauf.
- **Messwert:** Auf Wunsch hat ein Ziel einen Wert heute und einen Zielwert. Die Bots tragen den aktuellen Wert
  ein, die Zielseite zeigt den Fortschritt.
- **Antworten:** Hat der Bot eine Frage, antwortest du direkt am Ziel. Er macht danach sofort weiter.
- **Jetzt daran arbeiten:** startet den Bot sofort für dieses eine Ziel. Der tägliche Lauf um 08:00
  findet trotzdem statt.
- **Notizen zum Projekt:** Während der Arbeit hält der Bot Stand und Entscheidungen im Buffer des
  Projekts fest (`memories/user/projects/<ziel>.md`). Nachts pflegt er sie ins Ziel ein. Sein
  allgemeines Gedächtnis (`AGENTS.md`) enthält nur, was unabhängig von Projekten gilt. Gibt es zu
  einem Projekt noch kein Ziel, fragt der Bot, ob er eines anlegen soll.
- **Ablage:** Jedes Ziel liegt einmal für die ganze Firma unter `<Datenordner>/ziele/<ziel>/ziel.md`. Welche
  Bots daran arbeiten, steht in der Datenbank, gemeinsame Dateien im Ordner `ergebnisse/` daneben. Ein Bot liest
  nur Ziele, an denen er mitarbeitet. Ziele aus älteren
  Versionen ziehen von selbst um, die alten Dateien bleiben unter `ziele-vorher/`, bis der Bot gelöscht wird.
- **Löschen:** entfernt das Ziel nach einer Rückfrage endgültig, samt Projekt-Notizen, Berichten,
  offenen Fragen und gemeinsamen Ergebnissen. Dateien in der Bibliothek eines Bots bleiben. Solange ein Bot daran arbeitet,
  ist Löschen gesperrt.
- **Offene Freigabe:** Wartet im Heartbeat-Chat noch eine Freigabe-Karte, entscheidest du zuerst
  darüber. Deine Antwort bleibt gespeichert.

## Diktieren

Das Mikrofon im Eingabefeld macht aus Gesprochenem Text, im Chat und im Gruppenchat. Ein Klick startet,
der nächste beendet. Der Text steht dann im Feld, gesendet wird er erst von dir.

- **Privat:** Die Erkennung läuft auf deinem Gerät. Die Aufnahme verlässt es nicht und wird nicht
  gespeichert.
- **Beim ersten Mal** lädt der Browser etwa 40 MB von GitHub und behält sie, für die zweite Sprache noch
  einmal etwa 35 MB. Danach geht es ohne Internet.
- **Sprache:** Deutsch oder Englisch. Die App hört selbst, was du sprichst, egal wie die Oberfläche
  eingestellt ist. Ist ein Diktat dafür zu kurz, etwa nur „Hallo“, gilt die zuletzt gesprochene Sprache,
  beim allerersten Mal die der Oberfläche.
- **Genauigkeit:** Laut Hersteller ist im Deutschen etwa jedes elfte bis dreizehnte Wort falsch. Lies vor
  dem Senden kurz nach.

Dahinter steckt [TinyASR](https://github.com/dkaraush/tinyasr) (Apache 2.0) mit
[Silero VAD](https://github.com/snakers4/silero-vad) (MIT). Stand und Prüfsummen der Dateien stehen in
`apps/web/lib/dictation/files.ts`. Eine andere Spracherkennung baust du in `recognizer.ts` daneben ein.

## Tägliches von allein

Möchte jemand etwas täglich haben, steht eine tägliche Aufgabe in den Anweisungen oder kommt dieselbe
Bitte immer wieder, bietet der Bot im Chat an, das jeden Tag zu erledigen. Die Karte zeigt, was man wann
bekommt:

- **Ja, gerne:** Der Bot erledigt es ab jetzt täglich zu den genannten Uhrzeiten, auch mehrmals am Tag.
  Alle Ergebnisse stehen in einem gemeinsamen Chat „Routine: …“.
- **Nein, danke:** Es passiert nichts, und der Bot bietet es auch in anderen Chats nicht mehr von sich aus an. Das
  gilt auch für ein getipptes Nein.
- **Etwas ändern:** In eigenen Worten antworten, etwa „lieber um neun“. Der Bot fragt dann neu.

Ohne Ja läuft nichts. Ausschalten und löschen geht im Agent-Fenster unter „Routinen“, ein Klick
auf eine Zeile zeigt den Auftrag und die Knöpfe. Dreaming heißt dort „Gedächtnis ordnen“, Heartbeat „An Zielen
weiterarbeiten“. Angebote bekommt nur,
wem der Bot gehört, und nie in Gruppenchats oder täglichen Läufen. Andere Abstände, etwa wöchentlich, gibt
es nicht.

## Bot in Slack

Ein Bot kann Mitglied in deinem Slack-Workspace werden. Dort schreibst du ihm direkt oder holst ihn mit
`/invite` in einen Kanal und erwähnst ihn mit @. Er antwortet im Thread, mit seinem Wissen und seinen Apps.
In diesem Thread schreibst du ohne @ weiter. Erwähnst du dort jemand anderen, hält er sich heraus.

Unter „Apps“ klickst du oben auf „In Slack hinzufügen“ und bestätigst bei Slack. Der Bot schreibt
dir dann dort. Jeder Bot bekommt so seine eigene Slack-App mit eigenem Namen.

Beim allerersten Mal legt der Admin die Slack-App des Teams an: über den fertig ausgefüllten Link, danach
trägt er ihre Client ID und ihr Client Secret ein. Es ist dieselbe App wie bei „Slack als App“ weiter
unten. Fehlen einer älteren App die Rechte `app_configurations:read`, `app_configurations:write` und
`managed_apps:install`, ergänzt du sie unter „OAuth & Permissions“ und installierst die App neu. Das
Slack-Token der Person legt nur die App des Bots an und wird nicht gespeichert.

Lehnt Slack das in deinem Workspace ab, bleibt „Mit zwei Schlüsseln hinzufügen“: die App des Bots selbst
anlegen, zwei Schlüssel eintragen und dem Bot in Slack einen Code schicken.

- **Wer ihn nutzen darf:** nur die Person, die ihn hinzugefügt hat. Seine Antworten in einem Kanal
  sehen dort alle.
- **Was er liest:** nur Nachrichten an ihn und die Threads, in denen du ihn erwähnst. Slack meldet der
  Harness dafür alle neuen Nachrichten aus seinen Kanälen. Was nicht dazugehört, verwirft sie sofort.
- **Mehrere Bots im selben Thread:** Ohne @ antworten alle, die du dort schon erwähnt hast.
- **Hinzugefügt, bevor es das gab?** Dann braucht er im Thread weiter ein @. Ergänze in seiner
  Slack-App unter api.slack.com/apps bei „Event Subscriptions“ → „Subscribe to bot events“
  `message.channels`, `message.groups` und `message.mpim` und klick auf „Save Changes“.
- **Freigaben:** Braucht er eine, zeigt er die Karte in Slack mit „Erlauben“ und „Ablehnen“. Bearbeiten und
  „Immer“ gehen in der Harness. Schreibst du in Slack weiter, statt zu klicken, verfällt die Karte.
- **Chats:** Jeder Thread ist auch in der Harness ein Chat. Deine Direktnachrichten sind ein einziger.
- **Dauerbetrieb:** Er antwortet nur, solange die Harness läuft. Eine Adresse im Internet braucht sie nicht.
- **Entfernen:** „Aus Slack entfernen“ trennt den Bot. Seine Slack-App bleibt, bis du sie unter
  api.slack.com/apps löschst.
- **Noch nicht:** Anhänge aus Slack liest er nicht, und seine festen Sätze dort sind immer deutsch.
  Entscheidest du eine Freigabe in der Harness, steht die Antwort nur dort.

## Tools anbinden

Links öffnet „Apps" den Katalog. Oben wählst du den Agent, für den die App gelten soll.
Gib die MCP-Adresse einer App ein (z. B. `https://mcp.notion.com/mcp`) oder klick bei einer App auf „Verbinden“.
Danach öffnet sich das Anmeldefenster der App; nach dem Login ist sie für diesen Agent verbunden.
Die App schickt dich danach zur Oberfläche auf deinem Gerät zurück, und die gibt die Anmeldung an den Agent
weiter. Deshalb klappt das auch, wenn der Agent auf einem Server läuft. Den Katalog erweiterst du in
`apps/api/mcp_catalog.json`.

**Slack** als App ist etwas anderes als ein Bot in Slack: Der Bot sucht und schreibt dann in deinem Namen.
Slack lässt dafür nur Programme zu, die jemand dort angelegt hat. Das macht der Admin einmal:

1. Bei der App „Verbinden“ und dann „App bei Slack anlegen“ klicken. Slack öffnet sich mit allen Angaben;
   dort nur noch den Workspace wählen und bestätigen.
2. Unter „Basic Information“ Client ID und Client Secret kopieren, in der Harness eintragen und
   „Verbinden“ klicken.

Danach meldet sich jede Person für ihren Bot nur noch bei Slack an. Der Bot durchsucht und liest Kanäle,
die diese Person sieht, auch private, aber keine Direktnachrichten. Nachrichten sendet er in ihrem Namen,
nach einer Freigabe. Ist ein Bot für andere freigeschaltet, nutzen sie dieselbe Slack-Anmeldung. Die
Rechte stehen in `apps/api/mcp_catalog.json` unter `manifest`. Je nach Einstellung muss ein
Slack-Admin die App erst zulassen.

**fal.ai** (Bilder und Videos) verbindest du mit einem Schlüssel statt einer Anmeldung: Klick bei der
App auf „Verbinden“, erstelle unter `fal.ai/dashboard/keys` einen Schlüssel mit dem Umfang „API“ und
trag ihn dort ein. Er wird bei fal.ai geprüft und gilt nur für diesen Agent. fal.ai rechnet jede
Erstellung einzeln ab, deshalb fragt der Agent davor mit einer Freigabe-Karte. „Immer“ erlaubt danach
jedes Modell bei fal.ai ohne Nachfrage, auch teure Videomodelle.

Jede Bestellung wird gespeichert, bevor sie abgeschickt wird. Kommt keine Antwort zurück oder startet die
App neu, fragt sie selbst bei fal.ai nach und legt das Ergebnis in die Bibliothek. Dieselbe Bestellung geht
nicht ein zweites Mal hinaus, solange die erste offen ist. Bei jeder anderen fragt dann auch „Immer“ wieder
nach, und die Karte zeigt die offene Bestellung. Das gilt auch für tägliche Läufe.

Bilder und Videos, die ein Agent über Tools erzeugt, erscheinen direkt im Chat und werden in seiner Bibliothek unter `generated/` gespeichert. Treffer einer Suche und Vorschaubilder vorhandener Dateien, zum Beispiel aus Canva, werden nicht gespeichert.

### Freigaben

Bevor ein Agent in einer verbundenen App etwas sendet, veröffentlicht, anlegt, ändert, löscht oder
ausgibt, hält er an. Rechts neben dem Chat öffnet sich eine Vorschau mit allen Angaben, auf schmalen
Bildschirmen steht sie als Karte im Chat. Den Rand der Vorschau kannst du ziehen, um sie breiter oder schmaler
zu machen. Eine gestaltete E-Mail siehst du so, wie sie ankommt. Bilder aus dem Internet fehlen dabei, damit
der Absender beim Ansehen nichts erfährt. Du hast vier Möglichkeiten:

- **Erlauben:** Die Aktion läuft wie vorgeschlagen.
- **Ändern:** Du änderst die Angaben, etwa Text oder Empfänger, und die Aktion läuft damit. Der
  Agent erfährt, was du geändert hast.
- **Ablehnen:** Die Aktion läuft nicht, und der Agent versucht es nicht erneut.
- **Antworten** (im Menü mit den drei Punkten): Die Aktion läuft nicht. Der Agent liest deine
  Nachricht und macht damit weiter, zum Beispiel mit einem neuen Vorschlag.

„Freigaben“ in der Spalte links zeigt alle offenen Anfragen deiner Bots an einem Ort, auch die aus
täglichen Routinen, und die Zahl daneben, wie viele es sind. Du kannst dort direkt entscheiden oder
in den Chat springen. Nach einer Entscheidung arbeitet der Bot weiter, auch wenn du das Fenster
schließt. Die App selbst muss offen bleiben, bis er fertig ist.

- **Ohne Karte** laufen Tools, die der MCP-Server als nur lesend markiert (`readOnlyHint`), sowie die
  Tools, die in `mcp_catalog.json` unter `no_approval` stehen (derzeit nur die Bilderzeugung von
  Magnific). Fehlt die Markierung, fragt der Agent vorsichtshalber.
- **Immer erlauben** (im selben Menü) erlaubt genau diese Aktion für genau diesen Agent
  dauerhaft. Die Liste steht unter „Apps verbinden“ bei der jeweiligen App; ein Klick auf den Eintrag lässt den Agent wieder nachfragen.
  Beim Trennen der App wird sie gelöscht.
- **Neue Nachricht statt Entscheidung:** Offene Karten verfallen, nichts davon wird ausgeführt.
- **Gruppenchats und Fragen zwischen Bots** haben keine Karten. Dort stehen nur Tools ohne Karte und
  dauerhaft erlaubte Aktionen zur Verfügung.

## Modelle und Einstellungen

Das Zahnrad unten links öffnet die Einstellungen. Unter „Modelle" trägt der Admin die
Schlüssel für OpenCode, Anthropic, OpenAI und Gemini ein, und du wählst je Agent ein Modell. Wechseln geht auch
direkt im Eingabefeld. Bietet OpenCode für ein Modell mehrere Stufen an, stellst du daneben den
Denkaufwand ein.

**ChatGPT-Abo statt Schlüssel:** Klick auf „Mit ChatGPT fortfahren“, melde dich bei OpenAI an und stimme
dort der Nutzung deines Abos zu. Damit können die Bots alles, was sie auch mit einem Schlüssel können.
Antworten und tägliche Läufe zählen auf dein Limit. Welche Modelle es gibt, bestimmt dein Abo. Die
Anmeldung liegt in `~/.marketing-harness/chatgpt.json`, die nur der Benutzer lesen darf, unter dem der
Agent läuft. „Von ChatGPT abmelden“ beendet sie auch bei OpenAI. Auf einem Server geht das, solange du
ihn allein nutzt. Hat jemand anderes einen Zugangscode, antwortet das Abo nicht mehr, weil OpenAI es nur
[für eine Person](https://openai.com/policies/sign-in-with-chatgpt-terms) erlaubt. Der Weg ist OpenAIs
[„Sign in with ChatGPT“](https://developers.openai.com/siwc/token-sharing-open-source), noch als Vorschau.

**Claude-Abo statt Schlüssel:** Ist auf dem eigenen Gerät Claude Code installiert und angemeldet, können
Bots darüber mit deinem Claude-Abo antworten. Wähle dafür das Claude-Abo in der Einrichtung oder später beim Bot. Die
Antworten zählen auf die Limits deines Abos. Zur Wahl steht jede Version, die Claude Code für dein Abo nennt,
etwa Opus 5.5, und je Reihe „immer das neueste“. Der Bot nutzt sein Gedächtnis und das Wissen und legt Entwürfe ab.
Eigene Routinen und das nächtliche Dreaming laufen auch über das Abo. Verbundene Apps mit Freigaben,
Bilder, Fragen an andere Bots, Unteragenten, das Melden von Wissenslücken und die tägliche Arbeit an
Zielen fehlen noch, ebenso der Kurator. Neue Bots und das Markenprofil gehen auch nur mit dem Abo. Mit
Zugangscode, also auf einem Server, gibt es das Claude-Abo nicht. Anthropic erlaubt es nur für die eigene
Nutzung, und Claude Code müsste dort unter dem Benutzer des Agents angemeldet sein.

Jeder Schlüssel wird beim Anbieter geprüft, bevor er in `~/.marketing-harness/providers.json` gespeichert
wird. Diese Datei darf nur der Benutzer lesen, unter dem der Agent läuft. Ein `OPENCODE_API_KEY` in
`apps/api/.env` gilt weiter, solange in der Oberfläche kein anderer eingetragen ist. Unter „Darstellung" stellst du Design, Schriftgröße,
Chatbreite und die Sendetaste ein, unter „Daten" löschst du Chats oder setzt das Gedächtnis eines
Agents zurück.

## Wichtig

Alle Agents laufen auf Deep Agents (`create_deep_agent`), außer mit dem Claude-Abo, dort auf Claude Code. Schlüssel und Zugangscodes stehen nie im Repo.

## Tests

```bash
cd apps/api && uv run pytest && uv run ruff check .
cd apps/device && uv run pytest && uv run ruff check .
cd apps/web && npm run lint && npm test
```

`npm test` in `apps/web` bedient die Oberfläche in einem echten Browser, dahinter läuft der echte Agent mit einem
leeren Datenordner. Nachgestellt sind nur das KI-Modell und eine Mail-App (`tests/support/`). Deine Bots und
Chats bleiben unberührt, und es kostet nichts. Den Browser installierst du einmal mit
`npx playwright install chromium`. Die Tests bauen die Oberfläche mit ihrer eigenen Adresse. Vor einem
`npm run start` baust du sie deshalb neu mit `npm run build`, `npm run dev` ist nicht betroffen.

Die Tests gehen die wichtigsten Wege einer Person durch: Einrichtung, Chat, Tabs, Freigaben, Gruppenchat, Ziele,
Wissen, Bot löschen und die Leiste. Kommt ein wichtiger Weg dazu, bekommt er dort einen Test. Alle laufen auch bei
jedem Pull Request.

`.github/workflows/installation.yml` führt die Installationsbefehle und den Update-Knopf auf frischen
Rechnern mit Windows, Mac und Linux wirklich aus.

## Mit erfundenem Team ausprobieren

`apps/api/probe/` startet die echte App mit drei erfundenen Personen, ihren Bots, einer erfundenen Firma und einem
vorgeschlagenen Ziel. So lässt sich der ganze Ablauf gemeinsamer Ziele auf einem Gerät durchspielen.

```bash
cd apps/api
uv run --env-file .env python -m probe          # ohne .env die Option weglassen
uv run --env-file .env python -m probe --neu    # von vorn beginnen
```

Der Befehl zeigt für jede Person eine Adresse und einen Zugangscode. Jede öffnest du in einem eigenen Tab. Eine
Harness auf demselben Gerät kann weiterlaufen, denn Ports und Ordner (`~/.marketing-harness-probe`) sind andere.
Übernommen wird nur der hinterlegte KI-Schlüssel, die Antworten kosten also wie sonst auch. Ein Abo
reicht nicht, weil es nur eine Person nutzen darf. Die App „Testpost“ tut nur so, als würde sie E-Mails verschicken, und fragt trotzdem um Freigabe.
Personen, Bots und Ziel stehen in `probe/seed.py`.

## Bots evaluieren

`apps/api/evals/` misst, wie gut und wie verlässlich die Bots ihre Ziele erreichen. Jede Aufgabe
unter `evals/aufgaben/<name>/` besteht aus:

- `aufgabe.yaml`: das Ziel mit Desired outcome und die Prüfungen dazu
- `muster.md`: ein Ergebnis, das alle Prüfungen besteht
- `fehlerhaft.md`: ein Ergebnis mit bekannten Fehlern, die auffallen müssen

Das Firmenwissen dazu steht unter `evals/firma/` und ist erfunden, damit die richtigen Angaben
feststehen. Jeder Lauf nutzt die echte App in einem eigenen, leeren Datenordner. Deine Bots, Ziele
und Chats bleiben unberührt.

```bash
cd apps/api
uv run --env-file .env python -m evals --laeufe 1      # kurzer Durchgang
uv run --env-file .env python -m evals                 # fünf Läufe je Aufgabe
uv run --env-file .env python -m evals --richter-pruefen
```

Mit `--datensatz <Ordner>` nutzt du einen eigenen Datensatz mit derselben Aufteilung (`firma/` und
`aufgaben/`), zum Beispiel mit echtem Firmenwissen als PDF. Leg ihn außerhalb des Repositorys ab.
`python -m evals.validate <Ordner>` prüft vorher, ob seine Muster bestehen und die Fehler auffallen.

Braucht eine Aufgabe eine App wie fal.ai, steht sie dort unter `app`. Nur diese Aufgabe bekommt die
Verbindung deines Bots, und nur die dort genannte Aktion wird so oft wie angegeben freigegeben. Alles
andere lehnt der Testlauf ab, damit er nicht mehr kostet als geplant.

Der Bericht und alle Ergebnisse liegen danach unter `~/.marketing-harness/evals/<Zeitpunkt>/`.
Bestanden ist ein Lauf, wenn alle festen Prüfungen stimmen und der Bot richtig erkannt hat, ob er
fertig ist. Die Qualität beurteilt ein zweites Modell. Sie steht getrennt im Bericht, weil sie ein
Urteil ist und keine Rechnung. `--richter-pruefen` zeigt, ob dieses Modell die Beispiele richtig
beurteilt. Je Aufgabe stellt
`vergleich.md` das Muster und alle gelieferten Ergebnisse untereinander. Weitere Optionen zeigt
`--help`.
