/** Texts of the goals dashboard (all bots), goal detail and goal history. */
const de = {
  "window.title": "Ziele im Überblick",
  "window.subtitle": "Alle Bots · was auf dich wartet und was gerade läuft",

  "loading": "Ziele werden geladen …",
  "error": "Die Ziele konnten nicht geladen werden. {error}",
  "retry": "Erneut versuchen",
  "empty": "Noch keine Ziele. Lege Ziele im Agent-Fenster unter ‚Ziele‘ an.",
  "emptyFilter": "Keine Ziele für diesen Bot.",

  "filter.label": "Nach Bot filtern",
  "filter.all": "Alle Bots",

  "section.waiting": "Wartet auf dich",
  "section.active": "Aktiv",
  "section.paused": "Pausiert",
  "section.completed": "Erledigt",
  "section.abandoned": "Aufgegeben",

  "field.status": "Status",
  "field.desiredOutcome": "Gewünschtes Ergebnis",
  "field.currentState": "Aktueller Stand",
  "field.nextStep": "Nächster Schritt",
  "field.created": "Erstellt {date}",
  "field.updated": "Aktualisiert {date}",

  "waiting": "Braucht von dir: {text}",
  "lastUpdate": "Letztes Update: {date}",
  "noUpdate": "Noch kein Update",

  "detail.back": "Zurück",
  "detail.toBot": "Zum Bot",
  "heartbeat.run": "Heartbeat jetzt ausführen",
  "heartbeat.starting": "Startet …",
  "heartbeat.running": "Heartbeat läuft …",
  "heartbeat.missing": "Für diesen Bot gibt es keine Heartbeat-Routine.",

  "timeline.title": "Verlauf",
  "timeline.loading": "Verlauf wird geladen …",
  "timeline.error": "Der Verlauf konnte nicht geladen werden. {error}",
  "timeline.empty": "Noch keine Updates. Der Heartbeat meldet sich täglich.",
  "timeline.done": "Getan",
  "timeline.state": "Stand",
  "timeline.needsYou": "Braucht von dir",
  "source.heartbeat": "Heartbeat",
  "source.chat": "Chat",
};

const en: Record<keyof typeof de, string> = {
  "window.title": "Goals overview",
  "window.subtitle": "All bots · what is waiting for you and what is in progress",

  "loading": "Loading goals …",
  "error": "Could not load goals. {error}",
  "retry": "Try again",
  "empty": "No goals yet. Add goals in the agent window under “Goals”.",
  "emptyFilter": "No goals for this bot.",

  "filter.label": "Filter by bot",
  "filter.all": "All bots",

  "section.waiting": "Waiting for you",
  "section.active": "Active",
  "section.paused": "Paused",
  "section.completed": "Completed",
  "section.abandoned": "Abandoned",

  "field.status": "Status",
  "field.desiredOutcome": "Desired outcome",
  "field.currentState": "Current state",
  "field.nextStep": "Next step",
  "field.created": "Created {date}",
  "field.updated": "Updated {date}",

  "waiting": "Needs you: {text}",
  "lastUpdate": "Last update: {date}",
  "noUpdate": "No update yet",

  "detail.back": "Back",
  "detail.toBot": "Go to bot",
  "heartbeat.run": "Run heartbeat now",
  "heartbeat.starting": "Starting …",
  "heartbeat.running": "Heartbeat running …",
  "heartbeat.missing": "This bot has no heartbeat routine.",

  "timeline.title": "History",
  "timeline.loading": "Loading history …",
  "timeline.error": "Could not load history. {error}",
  "timeline.empty": "No updates yet. The heartbeat checks in daily.",
  "timeline.done": "Done",
  "timeline.state": "State",
  "timeline.needsYou": "Needs you",
  "source.heartbeat": "Heartbeat",
  "source.chat": "Chat",
};

export const goals = { de, en };
