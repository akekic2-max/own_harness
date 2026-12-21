/** Texts of the goals dashboard (all bots), goal detail and goal history. */
const de = {
  "window.title": "Ziele",

  "loading": "Ziele werden geladen …",
  "error": "Die Ziele konnten nicht geladen werden. {error}",
  "retry": "Erneut versuchen",
  "empty": "Noch keine Ziele. Lege Ziele im Agent-Fenster unter ‚Ziele‘ an.",
  "emptyFilter": "Keine Ziele für diesen Bot.",
  "emptyStatus": "Keine Ziele in dieser Ansicht.",

  "filter.label": "Nach Bot filtern",
  "filter.all": "Alle Bots",
  "filter.status": "Nach Status filtern",

  "tile.waiting": "Wartet auf dich",
  "tile.active": "Aktiv",
  "tile.paused": "Pausiert",
  "tile.completed": "Erledigt",
  "tile.abandoned": "Aufgegeben",

  "row.waiting": "Wartet auf dich: {text}",
  "row.nextStep": "Nächster Schritt: {text}",
  "noUpdate": "Noch kein Update",

  "detail.back": "Zurück",
  "detail.toBot": "Zum Bot",
  "detail.missing": "Dieses Ziel ist nicht mehr verfügbar.",

  "waiting.title": "Wartet auf dich",
  "waiting.answer": "Im Chat antworten",

  "field.currentState": "Stand",
  "field.nextStep": "Nächster Schritt",
  "field.desiredOutcome": "Ziel",
  "field.created": "Erstellt {date}",
  "field.updated": "Aktualisiert {date}",

  "heartbeat.run": "Heartbeat jetzt ausführen",
  "heartbeat.starting": "Startet …",
  "heartbeat.running": "Heartbeat läuft …",
  "heartbeat.missing": "Für diesen Bot gibt es keine Heartbeat-Routine.",

  "timeline.title": "Verlauf",
  "timeline.loading": "Verlauf wird geladen …",
  "timeline.error": "Der Verlauf konnte nicht geladen werden. {error}",
  "timeline.empty": "Noch keine Updates. Der Heartbeat meldet sich täglich.",
  "timeline.needsYou": "Braucht von dir",
  "source.heartbeat": "Heartbeat",
  "source.chat": "Chat",
};

const en: Record<keyof typeof de, string> = {
  "window.title": "Goals",

  "loading": "Loading goals …",
  "error": "Could not load goals. {error}",
  "retry": "Try again",
  "empty": "No goals yet. Add goals in the agent window under “Goals”.",
  "emptyFilter": "No goals for this bot.",
  "emptyStatus": "No goals in this view.",

  "filter.label": "Filter by bot",
  "filter.all": "All bots",
  "filter.status": "Filter by status",

  "tile.waiting": "Waiting for you",
  "tile.active": "Active",
  "tile.paused": "Paused",
  "tile.completed": "Completed",
  "tile.abandoned": "Abandoned",

  "row.waiting": "Waiting for you: {text}",
  "row.nextStep": "Next step: {text}",
  "noUpdate": "No update yet",

  "detail.back": "Back",
  "detail.toBot": "Go to bot",
  "detail.missing": "This goal is no longer available.",

  "waiting.title": "Waiting for you",
  "waiting.answer": "Answer in chat",

  "field.currentState": "State",
  "field.nextStep": "Next step",
  "field.desiredOutcome": "Goal",
  "field.created": "Created {date}",
  "field.updated": "Updated {date}",

  "heartbeat.run": "Run heartbeat now",
  "heartbeat.starting": "Starting …",
  "heartbeat.running": "Heartbeat running …",
  "heartbeat.missing": "This bot has no heartbeat routine.",

  "timeline.title": "History",
  "timeline.loading": "Loading history …",
  "timeline.error": "Could not load history. {error}",
  "timeline.empty": "No updates yet. The heartbeat checks in daily.",
  "timeline.needsYou": "Needs you",
  "source.heartbeat": "Heartbeat",
  "source.chat": "Chat",
};

export const goals = { de, en };
