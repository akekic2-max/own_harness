/** Texts of the goals view: overview, goal detail, answering and creating a goal. */
const de = {
  "window.title": "Ziele",

  "loading": "Ziele werden geladen …",
  "error": "Die Ziele konnten nicht geladen werden. {error}",
  "retry": "Erneut versuchen",
  "empty.title": "Noch keine Ziele",
  "empty.text":
    "Sag einem Bot in einem Satz, was er erreichen soll. Er arbeitet dann jeden Tag daran weiter und meldet sich hier.",

  "summary.waiting.one": "1 wartet auf dich",
  "summary.waiting.other": "{count} warten auf dich",
  "summary.running": "{count} in Arbeit",
  "summary.paused": "{count} pausiert",

  "group.waiting": "Wartet auf deine Antwort",
  "group.running": "In Arbeit",
  "group.paused": "Pausiert",
  "group.closed": "Abgeschlossen",

  "row.next": "Als Nächstes: {text}",
  "row.working": "Arbeitet gerade daran",
  "row.asks": "{name} fragt:",

  "detail.state": "Stand jetzt",
  "detail.history": "Was bisher passiert ist",
  "detail.since": "seit {date}",
  "detail.working": "Gerade in Arbeit",
  "detail.back": "Alle Ziele",
  "detail.missing": "Dieses Ziel ist nicht mehr verfügbar.",
  "detail.outcome": "Was erreicht werden soll",
  "detail.next": "Als Nächstes",
  "detail.notes": "Notizen zum Projekt",
  "detail.openNotes": "Neu, wird nachts eingepflegt",
  "detail.run": "Jetzt daran arbeiten",
  "detail.edit": "Bearbeiten",
  "detail.pause": "Pausieren",
  "detail.resume": "Fortsetzen",
  "detail.delete": "Löschen",
  "detail.deleteConfirm":
    "Ziel „{title}“ endgültig löschen? Auch seine Notizen, Berichte und offenen Fragen werden gelöscht. Fertige Dateien bleiben in der Bibliothek.",

  "timeline.created": "Ziel angelegt",
  "timeline.answer": "Deine Antwort: {text}",
  "timeline.more": "{count} frühere Schritte anzeigen",

  "question.title": "{name} braucht deine Antwort",
  "question.placeholder": "Deine Antwort …",
  "question.send": "Antworten",
  "question.sending": "Sendet …",
  "question.hint": "Der Bot macht danach sofort weiter.",

  "file.close": "Schließen",
  "file.error": "Die Datei konnte nicht geöffnet werden.",

  "new.button": "Neues Ziel",
  "new.prompt": "Was soll erreicht werden?",
  "new.placeholder": "Zum Beispiel: Bis Ende März 300 Anmeldungen für den Onlinekurs gewinnen",
  "new.bot": "Welcher Bot?",
  "new.next": "Weiter",
  "new.working": "Die KI formuliert dein Ziel …",
  "new.questions": "Kurz nachgefragt",
  "new.answerPlaceholder": "Antwort (optional)",
  "new.review": "Passt das so?",
  "new.failed": "Die KI konnte keinen Vorschlag erstellen.",
  "new.manual": "Selbst ausfüllen",

  "form.title": "Titel",
  "form.status": "Status",
  "form.required": "Bitte alle Felder ausfüllen.",
  "form.save": "Speichern",
  "form.saving": "Speichert …",
  "form.cancel": "Abbrechen",
};

const en: Record<keyof typeof de, string> = {
  "window.title": "Goals",

  "loading": "Loading goals …",
  "error": "Could not load goals. {error}",
  "retry": "Try again",
  "empty.title": "No goals yet",
  "empty.text":
    "Tell a bot in one sentence what it should achieve. It then keeps working on it every day and reports back here.",

  "summary.waiting.one": "1 is waiting for you",
  "summary.waiting.other": "{count} are waiting for you",
  "summary.running": "{count} in progress",
  "summary.paused": "{count} paused",

  "group.waiting": "Waiting for your answer",
  "group.running": "In progress",
  "group.paused": "Paused",
  "group.closed": "Closed",

  "row.next": "Next: {text}",
  "row.working": "Working on it right now",
  "row.asks": "{name} asks:",

  "detail.state": "Where it stands",
  "detail.history": "What happened so far",
  "detail.since": "since {date}",
  "detail.working": "In progress right now",
  "detail.back": "All goals",
  "detail.missing": "This goal is no longer available.",
  "detail.outcome": "What should be achieved",
  "detail.next": "Up next",
  "detail.notes": "Project notes",
  "detail.openNotes": "New, worked in overnight",
  "detail.run": "Work on it now",
  "detail.edit": "Edit",
  "detail.pause": "Pause",
  "detail.resume": "Resume",
  "detail.delete": "Delete",
  "detail.deleteConfirm":
    "Permanently delete the goal “{title}”? Its notes, reports and open questions are deleted too. Finished files stay in the library.",

  "timeline.created": "Goal created",
  "timeline.answer": "Your answer: {text}",
  "timeline.more": "Show {count} earlier steps",

  "question.title": "{name} needs your answer",
  "question.placeholder": "Your answer …",
  "question.send": "Answer",
  "question.sending": "Sending …",
  "question.hint": "The bot continues right after that.",

  "file.close": "Close",
  "file.error": "The file could not be opened.",

  "new.button": "New goal",
  "new.prompt": "What should be achieved?",
  "new.placeholder": "For example: win 300 sign-ups for the online course by the end of March",
  "new.bot": "Which bot?",
  "new.next": "Continue",
  "new.working": "AI is drafting your goal …",
  "new.questions": "Quick questions",
  "new.answerPlaceholder": "Answer (optional)",
  "new.review": "Does this look right?",
  "new.failed": "The AI could not create a suggestion.",
  "new.manual": "Fill in myself",

  "form.title": "Title",
  "form.status": "Status",
  "form.required": "Please fill in all fields.",
  "form.save": "Save",
  "form.saving": "Saving …",
  "form.cancel": "Cancel",
};

export const goals = { de, en };
