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

  "detail.back": "Alle Ziele",
  "detail.toBot": "Chat mit dem Bot öffnen",
  "detail.missing": "Dieses Ziel ist nicht mehr verfügbar.",

  "waiting.title": "Der Bot braucht deine Antwort",
  "waiting.answer": "Im Chat antworten",

  "field.currentState": "So weit ist der Bot",
  "field.nextStep": "Das passiert als Nächstes",
  "field.desiredOutcome": "Das soll erreicht werden",
  "field.created": "Erstellt {date}",
  "field.updated": "Aktualisiert {date}",

  "heartbeat.run": "Bot jetzt weiterarbeiten lassen",
  "heartbeat.hint": "Startet den Heartbeat: Der Bot arbeitet sofort am nächsten Schritt, statt bis zum täglichen Lauf zu warten.",
  "heartbeat.starting": "Startet …",
  "heartbeat.running": "Der Bot arbeitet daran …",
  "heartbeat.missing": "Für diesen Bot gibt es keine Heartbeat-Routine.",

  "timeline.title": "Was bisher passiert ist",
  "timeline.loading": "Verlauf wird geladen …",
  "timeline.error": "Der Verlauf konnte nicht geladen werden. {error}",
  "timeline.empty": "Noch nichts passiert. Der Bot meldet sich täglich.",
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

  "detail.back": "All goals",
  "detail.toBot": "Open chat with the bot",
  "detail.missing": "This goal is no longer available.",

  "waiting.title": "The bot needs your answer",
  "waiting.answer": "Answer in chat",

  "field.currentState": "Where the bot stands",
  "field.nextStep": "What happens next",
  "field.desiredOutcome": "What should be achieved",
  "field.created": "Created {date}",
  "field.updated": "Updated {date}",

  "heartbeat.run": "Let the bot continue now",
  "heartbeat.hint": "Starts the heartbeat: the bot works on the next step right away instead of waiting for the daily run.",
  "heartbeat.starting": "Starting …",
  "heartbeat.running": "The bot is working on it …",
  "heartbeat.missing": "This bot has no heartbeat routine.",

  "timeline.title": "What has happened so far",
  "timeline.loading": "Loading history …",
  "timeline.error": "Could not load history. {error}",
  "timeline.empty": "Nothing has happened yet. The bot checks in daily.",
  "timeline.needsYou": "Needs you",
  "source.heartbeat": "Heartbeat",
  "source.chat": "Chat",
};

export const goals = { de, en };
