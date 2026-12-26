/** The short tour through the main screen: one title and one text per stop. */
const de = {
  "label": "Kurze Tour",
  "progress": "{step} von {total}",
  "skip": "Überspringen",
  "back": "Zurück",
  "next": "Weiter",
  "done": "Los geht’s",
  "restart": "Tour starten",
  "restart.hint": "Zeigt noch einmal kurz, wo du was findest.",

  "bots.title": "Deine Bots",
  "bots.text": "Jeder Bot hat seine eigene Aufgabe. Klick einen an, um mit ihm zu arbeiten. Weitere legst du oben mit „Neuer Bot“ an.",
  "chat.title": "Aufgabe geben",
  "chat.text": "Schreib hier, was der Bot für dich erledigen soll. Dateien kannst du einfach anhängen.",
  "knowledge.title": "Wissen",
  "knowledge.text": "Was alle Bots über deine Firma wissen sollen: Marke, Regeln und Dokumente.",
  "goals.title": "Ziele",
  "goals.text": "Für alles, was länger dauert. Du siehst, woran deine Bots arbeiten und wo sie eine Antwort von dir brauchen.",
  "approvals.title": "Freigaben",
  "approvals.text": "Bevor ein Bot in einer App etwas ändert oder verschickt, fragt er dich. Offene Anfragen findest du hier.",
  "profile.title": "Apps und Einstellungen",
  "profile.text": "Ganz rechts verbindest du Apps mit deinem Bot. Daneben sind die Einstellungen, dort kannst du diese Tour noch einmal starten.",
};

const en: Record<keyof typeof de, string> = {
  "label": "Quick tour",
  "progress": "{step} of {total}",
  "skip": "Skip",
  "back": "Back",
  "next": "Next",
  "done": "Let’s go",
  "restart": "Start tour",
  "restart.hint": "Briefly shows you again where to find what.",

  "bots.title": "Your bots",
  "bots.text": "Each bot has its own job. Click one to work with it. Add more with “New bot” at the top.",
  "chat.title": "Give it a task",
  "chat.text": "Write here what the bot should do for you. You can simply attach files.",
  "knowledge.title": "Knowledge",
  "knowledge.text": "What all bots should know about your company: brand, rules and documents.",
  "goals.title": "Goals",
  "goals.text": "For everything that takes longer. You see what your bots are working on and where they need an answer from you.",
  "approvals.title": "Approvals",
  "approvals.text": "Before a bot changes or sends something in an app, it asks you. You find open requests here.",
  "profile.title": "Apps and settings",
  "profile.text": "On the far right you connect apps to your bot. Next to it are the settings, where you can start this tour again.",
};

export const tour = { de, en };
