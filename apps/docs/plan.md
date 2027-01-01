# Plan: own_harness-Oberfläche nach dem Aufbau von Grok Bot

Stand: 17.12.2026. Vorgabe: Backend bleibt Deep Agents (seit Schritt 20 wahlweise Claude Code); die UI wird wie Grok Bot aufgebaut.
Nur Struktur übernehmen, keine Logos, Namen oder Assets von xAI.
Der Agent läuft auf dem eigenen Gerät oder auf einem Server fürs Team (siehe `apps/README.md`).
Unter Windows, Mac und Linux öffnet sich die Oberfläche als eigene App.

## Belege

- REA `analyze_javascript_application` auf `Grok Bot/resources/app.asar` (Summary, record-and-continue):
  982 Dateien, Integritätswidersprüche nur bei nativen `.node`/`.exe`.
- CSS-Tokens: pane `#191919`, chrome `#141414`, Text `#f5f5f5`, Akzent `#71aeff`, Sidebar 280px
  (Rail 88px), Chat min. 424px, Bubble-Radius 18px, Menü 16px / Zeile 10px.
- Live-Aufnahme Bot-Chat: Sidebar (Suche/Neu, Bot-Zeilen mit Vorschau + Ungelesen, Gruppen,
  Gruppenchats, Profil unten) | Chat (Karten, Composer-Pille) | Bot-Panel (Profil,
  Tabs Aktivität/Bibliothek, Einstellungsblöcke).

## Zuordnung Grok-UI -> Deep-Agents-Baustein (kein neues Agent-Konzept im Backend)

| Grok-Bereich | Deep Agents |
|---|---|
| Bot | Agent-Ordner (`AGENTS.md`, `agent.json`) |
| Bibliothek | Dateien im `FilesystemBackend` des Agents |
| Gelerntes | `AGENTS.md` (MemoryMiddleware) |
| Skills | `skills/` (SkillsMiddleware) |
| Aktivität | Verlauf/Tool-Aufrufe aus Checkpointer bzw. Chat-Store |
| Freigabe-Karte | Human-in-the-loop (`interrupt_on`) |
| Gruppenchat / @ | Agent-zu-Agent über Backend, Subagents/`task` |

## Schritte (je ein PR)

1. ✅ Design-Tokens + dreispaltiges Gerüst + Agent-Panel (Branch feat/web-grok-layout-step1),
   dazu Modellauswahl als eigenes Menü.
2. ✅ **Sidebar** – Suche/Neu als Icon-Knöpfe oben, Agent-Zeilen mit letzter Nachricht + Ungelesen-Punkt,
   Gruppen (nach Vorlage), Profil + Apps unten. Backend: letzte Nachricht je Agent.
   - Umgesetzt: Suche/Neu, Verlauf mit Umbenennen/Löschen, Agent-Zeilen mit Bearbeiten-Stift,
     Profil + Apps unten.
3. ✅ **Chat + Composer** – Titel-Pille, Antworten als Karten, Nutzer-Bubbles 18px, Composer-Pille,
   „neue Nachrichten“-Pille.
   - Umgesetzt: Titel-Pille, Antwortkarten, Nutzer-Bubbles, Composer-Pille mit Modell/Effort,
     „neue Nachrichten“-Pille.
4. ✅ **Agent-Panel (rechts)** – Bearbeiten (Name, Bild, AGENTS.md, Modell, Apps) + **Bibliothek**
   (alle Assets, die im Chat geteilt/hochgeladen oder vom Agent erstellt wurden; Vorschau, Download).
   Panel minimierbar, Zustand bleibt gespeichert. ToolsView entfällt.
   - Umgesetzt: Panel minimierbar mit gespeichertem Zustand, Bibliothek mit Vorschau/Download,
     Agent-Fenster für Name, Bild, Anweisungen, Gedächtnis, Skills, Modell und Apps.
4b. ✅ **Agent erstellen** (Grok: bot-setup-flow, agent-avatar-editor, avatar-crop) – Dialog „Neuer Agent“:
   Name, Bild (Upload + Zuschnitt, Fallback Initiale), Rolle in eigenen Worten. Ein zweites
   OpenCode-Modell erzeugt daraus `AGENTS.md` + Kurzbeschreibung; Vorschau, bearbeitbar, erst
   „Erstellen“ legt den Agent-Ordner an. Nachträglich im Panel bearbeitbar: Name, Bild, `AGENTS.md`
   (direkt oder „mit KI überarbeiten“ per Änderungswunsch), Modell. Writer-Modell
   `AGENT_WRITER_MODEL=deepseek-v4.1-flash` (braucht Region „Global“ im OpenCode-Workspace). Backend: Agents nicht
   mehr nur aus team.toml, sondern auch selbst angelegt (store).
   - Umgesetzt (Branch feat/new-agent): Sidebar-Knopf „Neuer Bot“, Dialog mit Beschreibung,
     KI-Rückfragen, bearbeitbarem Entwurf (Name, Kurzbeschreibung, Farbe, Modell, `AGENTS.md`),
     Generator `deepseek-v4.1-flash` (`HARNESS_BUILDER_MODEL`), eigene Agents in
     `custom_agents.json`, Löschen im Agent-Fenster; offen: Bild-Upload im Dialog und
     „mit KI überarbeiten“ im Panel.
4c. ✅ **Wissen (Knowledge Factory, Stufe 1)** – Sidebar-Eintrag „Wissen“ oben, eigenes Fenster mit
   Tabs „Regeln“ und „Dokumente“; Team pflegt, Agents nur lesend.
   - Regeln: `organization_memory.md`, für alle Agents in `memory=[...]` (immer im Prompt), deny write.
   - Dokumente: Upload PDF/DOCX/TXT/MD → Original + extrahierter Text (`.md`) unter
     `<data_dir>/wissen/`, per CompositeBackend-Route `/wissen/` read-only in jeden Agent eingehängt;
     Agents suchen mit `grep`/`read_file` (Deep-Agents-Bordmittel, kein Vektor-Index).
     Neue Deps: `pypdf` (PDF-Text), `python-docx` (Word-Text).
   - Gedächtnis aufgeteilt: `user_memory.md` pro Teammitglied (Route `/nutzer/`, Agent schreibt)
     + Organisation (read-only); Altbestand `memories/gelernt.md` wird einmalig migriert.
   - Umgesetzt: `knowledge.py` (Regeln, Index, Upload/Extraktion, Nutzer-Gedächtnis), API unter
     `/api/knowledge/*`, Agent-Fenster mit Gedächtnis-Tab und Verweis aufs Wissen-Fenster.
   - Später, falls Hunderte Dokumente: Volltext-/Vektorsuche als Tool.
4d. **Memory und Ziele für dauerhafte Bots** (Branch feat/memory-goals)
   - Ein Bot gehört genau einer Person; Nutzer-Memory und Ziele liegen daher **pro Bot** im
     Workspace (heute teilen sich alle Bots eines Owners `users/<owner>/user_memory.md`).
   - Rolle: `AGENTS.md` → `instructions.md` (Hauptagent und Subagenten, Vorlagen und bestehende
     Workspaces werden umbenannt); weiterhin schreibgeschützt.
   - Nutzer-Memory: `/memories/user/AGENTS.md` (verdichteter Kern & Index), vom Agent beschreibbar.
     Migration: Inhalt aus `users/<owner>/user_memory.md` bzw. `memories/gelernt.md` wird beim
     ersten Start übernommen, Altdatei bleibt liegen.
   - Ziele: `/memories/user/goals/<slug>.md` mit Status (active, paused, completed, abandoned),
     Abschlusskriterium, aktuellem Stand, nächstem Schritt; immer im Prompt, Agent aktualisiert sie.
   - „Neuer Bot“: höchstens zwei Rückfragen, die erste zum gewünschten Ergebnis. Ziele
     und Routinen kommen dabei nicht vor. Agent-Fenster zeigt Ziele.
   - Umgesetzt: Zielformat (Frontmatter status/created/updated, Desired outcome,
     Current state, Next step), Reiter „Ziele“ mit Hinzufügen/Bearbeiten, Standardabschnitte
     „Ziele“ und „Memory Buffer“ in neuen `instructions.md`, `buffer.md`, zentraler Skill
     `dreaming` (verdichtet nur in `AGENTS.md`, schreibt keine Ziele), Routinen (täglich zur
     Uhrzeit, Europe/Berlin, eigener Chat je Routine, Standard-Routine Dreaming 03:00).
   - Seit 29.12.2026 stehen die Standardabschnitte nicht mehr in jeder `instructions.md`, sondern nur in
     den Grundregeln (`BASE_PROMPT`). Selbst angepasste Abschnitte bleiben, das Bot-Fenster weist darauf hin.
   - Später: weitere Themendateien, Heartbeat für aktive Ziele.
4e. **Knowledge Factory: Flagging-Tool + Curator** (Branch feat/knowledge-factory)
   - Startbasis (Seed): Regeln (`organization_memory.md`) + hochgeladene Dokumente, wie bisher.
   - Flagging-Tool `wissen_melden` für alle Bots (fehlt/falsch/Widerspruch, Thema, Beschreibung,
     optional Vorschlag + Quelle); Meldungen im Wissen-Fenster.
   - Curator = System-Agent ohne Chat, täglich 04:00 (änderbar) + „Jetzt ausführen“. Liest offene
     Meldungen + alle Chats seit letztem Lauf (Korrekturen/Ergänzungen des Nutzers) + Seed.
     Pflegt ohne Freigabe `/wissen/fachwissen/<thema>.md` (Vorrang vor Dokumenten) und
     `organization_memory.md` (hinzufügen, ändern, löschen). Dokumente bleiben Originale.
   - Absicherung: Änderungsprotokoll pro Datei (Grund, Quelle, vorher/nachher) mit Rückgängig.
4f. **Ziele: KI-Hilfe, Heartbeat, Dashboard** (Branch feat/goals-heartbeat)
   - Zieldatei bleibt im Format aus 4d (ein Next step, kein gespeicherter Plan).
   - KI-Hilfe beim Anlegen: formuliert Desired outcome mit prüfbaren Abschlusskriterien und den
     ersten Next step, stellt bei Unklarheit Rückfragen; Nutzer prüft und speichert.
   - Heartbeat = Standard-Routine je Bot, täglich 08:00 (änderbar), nur bei aktiven Zielen; setzt
     den Heartbeat-Thread fort, erledigt interne Schritte selbst, fragt bei Entscheidungen/Freigaben,
     nie Veröffentlichen/Versenden/Budget; pflegt Current state, Next step, updated; meldet je Ziel
     ein Update (getan, Stand, braucht dich) über Tool `ziel_update`.
   - Dashboard „Ziele“ in der Sidebar: alle Ziele aller Bots nach Status (wartet auf dich, aktiv,
     pausiert, erledigt), Detail mit Verlauf der Updates. Kein Prozentwert.
4h. ✅ **Ziele vereinfacht** – ersetzt die Oberfläche aus 4d und 4f, Zieldateien bleiben unverändert.
   - Anlegen mit einem Satz: Die KI fragt bei Bedarf nach und schlägt das Ziel vor, der Nutzer prüft es.
   - Übersicht in drei Gruppen: „Braucht deine Antwort“, „Läuft“ (pausierte ausgegraut),
     „Abgeschlossen“. Dieselbe Ansicht steht im Reiter „Ziele“ des Agent-Fensters.
   - Zieldetail: was erreicht werden soll, zuletzt erledigt mit Dateien, als Nächstes, Frage mit
     Antwortfeld. Knöpfe „Jetzt daran arbeiten“, „Bearbeiten“, „Pausieren“.
   - Antwort und „Jetzt daran arbeiten“ starten einen Lauf nur für dieses Ziel im Heartbeat-Chat.
     Der tägliche Lauf um 08:00 bleibt davon unberührt.
   - Bewusst weggelassen: Enddatum, Prozentwerte, Unterziele, Prioritäten.
4i. ✅ **Projektwissen am Ziel** – das Ziel ist das Projekt.
   - Jedes Projekt hat einen eigenen Buffer `memories/user/projects/<slug>.md` (Name wie das Ziel).
     Der Bot hält dort beim Arbeiten sofort Erledigtes, Entscheidungen und Vorgaben fest.
   - Dreaming pflegt den Projekt-Buffer nachts ins Ziel ein (Current state, Next step und Abschnitt
     `## Notes`). Danach leert der Code den Buffer. Das ersetzt die Regel aus 4d, dass Dreaming keine Ziele schreibt.
   - `AGENTS.md` enthält nur, was unabhängig von Projekten gilt. `buffer.md` ist der Buffer dafür.
     Alte Projekteinträge aus `AGENTS.md` ziehen beim nächsten Dreaming ins Ziel um.
   - Die App zeigt Notizen und noch nicht Eingepflegtes eingeklappt am Ziel.
   - Absicherung (`dreaming.py`): Nach jedem Dreaming prüft der Code, ob Einträge verschwunden sind.
     Fehlende bekommt der Bot einmal zurück, ebenso Zeilen in `AGENTS.md`, die ein Projekt nennen.
     Was dann noch fehlt, steht in `archiv.md`.
   - Projekt ohne Ziel: Die Notizen bleiben im Projekt-Buffer, der Bot fragt im Chat, ob er ein Ziel
     anlegen soll.
4g. ✅ **UI-Veredelung** (Branch feat/web-polish) – Struktur, Texte und Funktionen unverändert.
   - Tokens in `app/globals.css`: Flächen (chrome, pane, raised, field), Text (fg, muted, subtle),
     Linien, Statusfarben (danger, success, warning), Schatten-Ebenen, Radien, Typo-Stufe `text-2xs`.
   - Schrift Gabarito + JetBrains Mono, lokal eingebettet (`@fontsource-variable/*`).
   - Primäraktionen monochrom (`btn-primary`), auch Links, Auswahl und Fokus sind neutral.
   - Gemeinsame Klassen `btn-primary/-secondary/-danger`, `focus-field`, `scrim`; Fenster-Banner
     und Schließen-Knopf in `components/ui.ts`.
   - Einheitliche Übergänge, Fokusring, Scrollbars, Markdown (Code-Chips, Tabellen, Überschriften).
5. ✅ **Freigabe-Karten** – HITL der Deep-Agents-Engine im Chat als Karte (Erlauben/Ablehnen/Immer).
   - Umgesetzt: `interrupt_on` für alle App-Tools ohne `readOnlyHint`, auch in Subagents und
     Routinen; „Immer“ je Bot und Tool gespeichert und unter „Apps“ widerrufbar;
     Zähler „Freigaben“ in der Sidebar. In Gruppenchats und bei `frage_bot` gibt es keine Karten.
   - „Freigaben“ in der Sidebar öffnet ein Fenster mit allen offenen Anfragen aller Bots, nach Chat
     gruppiert, mit denselben Karten wie im Chat. Kein Verlauf.
   - Die Karte bietet alle vier Entscheidungen von Deep Agents: Erlauben, Bearbeiten, Ablehnen,
     Antworten.
6. ✅ **Gruppenchats** – @-Erwähnungen und `frage_bot`.
7. ✅ **„Wissen“ mit vier Bereichen** – Marke, Regeln, Dokumente, Gelerntes statt elf Seiten. Übersicht
   und reine Info-Seiten entfallen.
8. **Ablauf als Skill speichern** – aus einem gelungenen Chat, mit Entwurf durch die KI.
   - Umgesetzt: Knopf unter der letzten Antwort, Prüfen und Ändern, Löschen im Reiter „Skills“.
   - Offen: Test mit echtem KI-Modell (braucht einen API-Schlüssel). Bis dahin gilt die Funktion
     nach der Test-Regel in `CLAUDE.md` als nicht fertig.
9. **fal.ai verbinden** – Bilder und Videos, die der Bot in seiner Bibliothek ablegt.
   - Umgesetzt: Kachel mit Schlüsselfeld, Prüfung des Schlüssels bei fal.ai, Preis im Text und
     Freigabe-Karte vor jeder Erstellung.
   - Getestet: ein echtes Bild mit `run_model`.
   - Umgesetzt: Bestellungen über `submit_jobs` werden vorher gespeichert, das Ergebnis kommt auch
     nach Abbruch oder Neustart, nichts wird unbemerkt doppelt bestellt.
   - Offen: eine echte Bestellung über `submit_jobs`. Bis dahin gilt sie nach der Test-Regel in
     `CLAUDE.md` als nicht fertig.
10. ✅ **Figuren für Bots** – glänzende 3D-Figuren statt Kreisen mit Buchstaben, bei der Arbeit
   nachdenklich mit drei Punkten.
   - Körper und Gesichter sind mit Blender gerechnete Bilder in `apps/web/public/figures/`
     (`scripts/render_figures.py`), `components/Creature.tsx` legt sie übereinander.
   - Auswahl beim Anlegen und Bearbeiten, sonst Aussehen aus der ID.
   - Wer arbeitet, zählt der Server an einer Stelle (`activity.py`); die Oberfläche fragt alle 1,5 Sekunden.
11. ✅ **Neue Optik** – die Oberfläche ist bei jedem Bot gleich neutral, Farbe bringen nur die Figuren.
   - Farben, Radien und Knöpfe stehen als gemeinsame Werte oben in `globals.css`, je einmal hell und dunkel.
     Die Farbe eines Bots füllt nie eine ganze Fläche.
   - Links steht eine einzige Spalte (`Sidebar.tsx`): Suche, Bereiche (`AreaNav.tsx`) und Chats, die Wartenden
     zuerst (`conversations.ts`). Unter jedem Bot steht seine letzte Nachricht. Ältere Chats eines Bots stehen
     im Chat unter „Verlauf“.
   - Will ein Bot etwas abschicken, zeigt der Chat rechts die Vorschau mit den Knöpfen dazu
     (`ApprovalPreview.tsx`). Ihre Breite lässt sich mit der Maus ziehen und bleibt gespeichert (`SidePane.tsx`).
     Auf schmalen Bildschirmen steht stattdessen die Karte im Chat.
   - HTML in der Vorschau läuft abgeschottet: keine Skripte und nichts aus dem Internet, damit das Ansehen
     niemandem etwas verrät.
   - Chat und Fenster liegen auf einer hellen Fläche mit runden Ecken (`chatSurface` in `ui.ts`).
   - Ziele, Wissen, Freigaben und das Bot-Fenster liegen neben der Seitenleiste, immer nur eines.
   - Ziele sind eine ruhige Liste. Ein geöffnetes Ziel zeigt Stand, nächsten Schritt und den Verlauf.
   - Offen: Arbeit an einem Ziel im Chat ändert den Stand, erscheint aber nicht im Verlauf.
   - Die Marke ist eine ruhige Seite, jeder Abschnitt lässt sich dort ändern. Eigene Angaben liegen
     getrennt vom Ausgelesenen (`brand_edits.py`), darum überschreibt „Neu auslesen“ sie nicht.
     Einige verbreitete Schriften
     (Oswald, Cooper Hewitt, Lato) sind eingebaut, andere zeigt die App als Ersatzschrift.
12. **Installation mit einem Befehl und Update-Knopf** – für das eigene Gerät (Windows, Mac, Linux),
   der Knopf auch für den Server.
   - `apps/device/` bringt Python und Node.js mit und legt jede Version in einen eigenen Ordner.
     Darum läuft die App beim Update weiter und kann zurück auf die vorige Version.
   - Der Knopf legt nur eine Datei ab. Das Update macht der Wächter, auf dem Server `apps/update.sh`.
   - Neu ist, was auf `main` liegt. Eigene Versionsnummern gibt es bewusst nicht.
13. ✅ **Kurze Tour** – erklärt Ziele, Freigaben und Wissen in je einem Schritt, mit
   gekennzeichneten Beispielen aus denselben Bauteilen wie die echten Seiten (`components/tour/`).
   Startet nur auf Wunsch: am Ende der Einrichtung oder unter „Einstellungen“ → „Darstellung“.
14. ✅ **Tägliches von allein** – der Bot erkennt selbst, was sich jeden Tag lohnt, und bietet es auf
   einer Karte an (`routine_anbieten`). Das Wort „Routine“ muss dafür niemand kennen.
   - Die Karte nutzt dieselbe Pause wie die Freigaben. Erst das Ja des Besitzers legt Routinen an.
   - Was schon läuft oder abgelehnt wurde, steht in jedem Chat im Auftrag des Bots.
15. ✅ **Einstieg für neue Nutzer** – die Einrichtung beginnt mit einer Begrüßung, die sagt, wofür die App
   da ist, und endet mit dem fertigen Bot. Von dort geht es direkt zur ersten Aufgabe oder in die Tour.
   - Kommt nur einmal je Person. Das merkt sich der Server, nicht der Browser. Ein neues Fenster verbindet
     sich von selbst mit dem Agent auf demselben Gerät, für einen Server braucht es den Zugangscode.
16. **Slack verbinden** – über den offiziellen MCP-Server von Slack.
   - Slack registriert Programme nicht automatisch. Der Admin legt die App über einen fertig
     ausgefüllten Link an und trägt Client ID und Secret ein, danach meldet sich jede Person an.
   - Getestet: Anmeldung, Suche und Senden mit Freigabe gegen ein nachgestelltes Slack.
   - Mit echtem Slack klappt die Anmeldung. Offen sind dort Suche und Senden durch einen Bot. Bis
     dahin gilt die App nach der Test-Regel in `CLAUDE.md` als nicht fertig.
   - Dabei prüfen: Slack zählt Rechte je Person zusammen. Das gespeicherte Token dieser App könnte
     nach Schritt 17 auch Apps anlegen dürfen.
17. **Bot als Mitglied in Slack** – mit @ ansprechen, Antwort im Thread, eine Slack-App je Bot. Vorbild ist
   LangSmith Fleet von LangChain.
   - Die Verbindung geht von der Harness aus (Socket Mode), darum klappt sie auch auf dem eigenen PC.
   - Hinzugefügt wird er mit der Anmeldung bei Slack („Add to Slack“): Die Slack-App des Teams legt für
     den Bot eine eigene an und installiert sie. Die Slack-Doku nennt keinen nötigen Tarif.
   - Er antwortet nur der Person, die ihn hinzugefügt hat. Weitere Personen sind bewusst noch nicht
     vorgesehen.
   - Getestet: Beitritt, Antworten, Thread-Verlauf und Freigaben gegen ein nachgestelltes Slack.
   - Mit echtem Slack klappen das Hinzufügen nur mit der Anmeldung und die Antwort im Thread auf eine
     Erwähnung. Der Weg mit zwei Schlüsseln bleibt für Workspaces, die das ablehnen.
   - Offen sind dort Direktnachrichten, Freigaben per Knopf, Bilder und eine Erwähnung ohne Text. Bis
     dahin gelten diese Teile nach der Test-Regel in `CLAUDE.md` als nicht fertig.
   - Im Thread antwortet er auch ohne @. Getestet gegen das nachgestellte Slack, mit echtem noch offen
     und deshalb nicht fertig. Dafür braucht die Slack-App des Bots drei neue Ereignisse (`README.md`).
18. **Diktieren** – Mikrofon im Eingabefeld, die Erkennung läuft mit TinyASR im Browser.
   - Der Text landet im Feld und wird nicht von selbst gesendet.
   - Programm und Modell lädt der Browser beim ersten Mal in einem festen Stand mit Prüfsumme. So bleibt
     die Installation klein.
   - Die Sprache erkennt TinyASR aus der Aufnahme (`languageDetector.ts`). Zuerst galt die der Oberfläche,
     dann wurde aus Deutsch bei englischer Einstellung Unsinn.
   - TinyASR steht erst seit dem 29.12.2026 unter Apache 2.0, davor unter GPL 3. Ältere Stände nicht nutzen.
   - Getestet: in der laufenden App mit abgespielter deutscher Sprache als Mikrofon.
   - Offen: Test mit echtem Mikrofon unter Windows. Bis dahin gilt es nach der Test-Regel in `CLAUDE.md`
     als nicht fertig.
19. ✅ **Tabs** – oben stehen die offenen Chats, auch Gruppenchats (`TabBar.tsx`, `useTabs.ts`).
   - Der aktive Tab ist eine helle Pille über der Chatfläche und sagt, mit wem man schreibt. Rechts davon stehen die
     Knöpfe „Bot“, „Verlauf“ und „Bibliothek“. Einen eigenen Kopf hat der Chat nur auf dem Handy (`ChatHeader.tsx`).
   - Der aktive Tab folgt dem, was zu sehen ist. Wer etwas öffnet, muss die Tabs darum nicht kennen.
   - Bots antworten weiter, während man in einem anderen Tab ist (`useRuns.ts`). Lädt die Seite neu, bricht
     eine laufende Antwort weiterhin ab.
   - „Neuer Chat“ steht nur hier neben den Tabs, nicht noch einmal im Menü.
   - Die Zeile ist nur bei den Chats zu sehen. Ist etwas anderes offen, bleibt oben ein leerer Rand (`withoutTabs`
     in `ui.ts`), im App-Fenster mit den Fensterknöpfen.
20. ✅ **Claude-Abo über Claude Code** – ein weiterer Anbieter neben den API-Schlüsseln.
   - `engine/claude_code.py` startet je Antwort das installierte Claude Code (`claude -p`). Zugangsdaten
     liest die Harness nie, sie fragt nur nach dem Stand der Anmeldung (`claude_login.py`).
   - Der Bot liest nur seinen Ordner und das Wissen und schreibt nur Gedächtnis und Entwürfe.
   - Die wählbaren Versionen nennt Claude Code selbst, passend zum Abo. Neue Modelle kommen so von allein dazu.
   - Nur ohne Zugangscode: Auf einem Teamserver erlaubt Anthropic es nicht.
   - Getestet: Claude Code unter Linux mit nachgestelltem Modell, auch in der App.
   - Getestet unter Windows mit dem echten Dienst: Wissen finden, Entwurf und Notiz speichern, Chat fortsetzen.
   - Claude Code löscht alte Chats nach einer Weile selbst. Dann bittet der Bot um einen neuen Chat.
   - Danach: Apps mit Freigaben, Ziele, Fragen an andere Bots, Unteragenten und Bilder.
   - Reicht auch für die Einrichtung: Einzelne Fragen, etwa beim Anlegen eines Bots, stellt
     `claude_model.py`. Der Kurator braucht Werkzeuge und geht deshalb noch nicht.
21. **Deep Agents aktuell halten** – die App lädt Deep Agents als Paket von PyPI statt aus `libs/`.
   - Dependabot prüft montags auf neue Versionen und öffnet einen Pull Request (`.github/dependabot.yml`).
     Er kümmert sich nur um Deep Agents.
   - Geräte laden beim Update nur noch `apps/` herunter.
   - Offen: Dependabot in den Einstellungen des Forks einschalten und den ersten Pull Request abwarten.
22. **ChatGPT-Abo und OpenAI** – in der Einrichtung und den Einstellungen.
   - Weg: „Sign in with ChatGPT“ für Open-Source-Programme. `chatgpt_login.py` meldet an und erneuert,
     `openai_models.py` bringt Anfragen in die Form, die OpenAI beim Abo verlangt. Nicht genommen:
     `_ChatOpenAICodex` aus LangChain, das nutzt eine interne Adresse, die OpenAI dafür verbietet.
   - Läuft auf Deep Agents, darum gehen Apps, Ziele und Kurator wie mit einem Schlüssel.
   - Auf einem Server nur, solange niemand außer dem Admin Zugang hat (`plans.py`).
   - Getestet: der ganze Weg in der App samt Werkzeug gegen ein nachgestelltes OpenAI.
   - Offen: Test mit echtem ChatGPT-Abo und mit echtem OpenAI-Schlüssel. Bis dahin gilt beides nach der
     Test-Regel in `CLAUDE.md` als nicht fertig.
23. **Gemeinsame Unternehmensziele** – an einem Ziel arbeiten mehrere Bots verschiedener Personen. Das ist eine
    Fassung zum Ausprobieren: `python -m probe` startet sie mit einem erfundenen Team.
   - ✅ Ablage: Ein Ziel gehört der Firma, nicht mehr einem Bot. Es liegt unter `ziele/<slug>/ziel.md` und
     bleibt eine Datei, weil beide Engines sie so bearbeiten können (`goal_book.py`). Ersetzt den Ort aus 4d.
   - Wer daran arbeitet, steht in der Tabelle `goal_bots`. In der Datei könnte ein Bot sich selbst eintragen.
   - ✅ Ablauf: Jede Person schlägt vor, ein Admin startet, wem der Bot gehört, der stimmt zu (`goal_rights.py`).
     Ein Bot koordiniert und schreibt als einziger die Zieldatei, die anderen melden mit `ziel_update`.
   - ✅ Von selbst weiterarbeiten mit Tageslimit, Prüfung durch ein zweites Modell, Messwert.
   - ✅ Oberfläche: Bots auswählen, zustimmen, Zielseite für alle.
   - Offen: mit echten Modellen erproben. Mit dem Claude-Abo arbeiten Bots noch nicht an Zielen.
24. **Handy-App** – dieselbe Oberfläche auf schmalen Bildschirmen, auf dem Home-Bildschirm installierbar.
   - Die Bots laufen auf einem Gerät, das an bleibt. Das Handy erreicht es über `tailscale serve`, auf einem
     Server, einem VPS und einem PC gleich (`phone.py`, `install.sh`).
   - Liste, Chat, Gruppenchat, Freigaben, Vorschau als Blatt von unten, Mitteilungen je Bot. Ziele, Wissen
     und Gedächtnis bleiben am Computer.
   - Getestet: der ganze Weg vom QR-Code bis zur Antwort mit nachgestelltem Tailscale und nachgestelltem
     Mitteilungsdienst.
   - Offen: Test mit echtem Tailscale, auf einem echten iPhone und mit den echten Diensten von Apple und Google.
     Bis dahin gilt das nach der Test-Regel in `CLAUDE.md` als nicht fertig.
25. **Zwischen mehreren PCs wechseln** – im Menü am Namen wählt man, mit den Bots welches PCs man arbeitet.
   - Nutzt den Zugang der Handy-App. Der andere PC wird im Tailscale-Netz gefunden, ein kurzer Code ersetzt
     das Abtippen des Zugangscodes.
   - Getestet: zwei echte Agents, dazwischen ein nachgestelltes Tailscale-Netz.
   - Offen: Test mit echtem Tailscale zwischen zwei PCs. Bis dahin gilt das nach der Test-Regel in `CLAUDE.md` als
     nicht fertig.
26. **Workspaces der anderen ansehen** – im Menü am Namen steht, wer in der Firma mit welchen Bots arbeitet.
   - ✅ `GET /api/workspaces` gibt nur die öffentliche Karte eines Bots heraus (`AgentView.card`), nie Chats,
     Freigaben, Gedächtnis oder Anweisungen.
   - ✅ Ansicht eines fremden Workspace mit Bots und Zielen; freigegebene Bots öffnen sich im eigenen Workspace.
27. **Mit einem Link einladen** – er führt bis in den eigenen Workspace in der Desktop-App.
   - ✅ Einladung gilt einmal und sieben Tage (`invitations.py`). Erst beim Einlösen entsteht der Zugangscode.
   - ✅ Öffentliche Seite `apps/invite`: Tailscale, dann ein Befehl. Alles Geheime steht hinter `#`.
   - ✅ Nur die App ohne eigenen Agent (`server_app.py`). Die Oberfläche kommt vom Server und passt darum
     immer zu ihm. Mit der Adresse allein geht das auch für einen weiteren eigenen PC, dann fragt die App nach dem
     kurzen Code von dort oder dem Zugangscode.
   - Entschieden: erst der Befehl. Ein Installer zum Anklicken braucht bezahlte Signaturen für Mac und Windows.
   - Offen: Test mit echtem Tailscale und zwei Konten. Bis dahin gilt das nach der Test-Regel in `CLAUDE.md` als
     nicht fertig. Das Fenster selbst erneuert sich noch nicht von selbst,
     dafür führt man den Befehl noch einmal aus.

## Prüfung pro Schritt

`npm run lint`, `npm run build`, `npm test` (Browser-Tests), Sichtprüfung mit echtem Backend neben der Grok-Aufnahme,
Backend-Tests (`uv run pytest`) wenn API berührt. Für Tools gilt die Test-Regel in `CLAUDE.md`.
