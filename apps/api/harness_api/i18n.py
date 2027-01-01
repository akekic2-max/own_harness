"""UI language of the web client: German is the default, English is optional.

The browser sends `X-UI-Language: de|en` with every request. Only interface texts
produced by the backend are translated here; messages, instructions, memory, goals,
knowledge, bot names, prompts to models and stored content stay in their own language.
"""

import re
from typing import Any, Literal

from fastapi import Request

Language = Literal["de", "en"]
DEFAULT_LANGUAGE: Language = "de"
LANGUAGE_HEADER = "X-UI-Language"

# German UI texts and their English translations. Keys containing `{name}` placeholders
# are matched as templates by tr(); all other keys must match exactly.
GERMAN_TO_ENGLISH: dict[str, str] = {
    # Agent and chat lookups
    "Agent nicht gefunden": "Agent not found",
    "Chat nicht gefunden": "Chat not found",
    "Routine nicht gefunden": "Routine not found",
    "Gruppenchat nicht gefunden": "Group chat not found",
    "Dokument nicht gefunden": "Document not found",
    "Meldung nicht gefunden": "Report not found",
    "Thema nicht gefunden": "Topic not found",
    "Ziel nicht gefunden": "Goal not found",
    "Ein Admin muss das Ziel erst starten.": "An admin has to start the goal first.",
    "Dieser Bot arbeitet nicht an dem Ziel.": "This bot does not work on the goal.",
    "Die KI konnte keine Bots vorschlagen. Wähle sie bitte selbst aus.": (
        "The AI could not suggest bots. Please choose them yourself."
    ),
    "Datei nicht gefunden": "File not found",
    "App nicht im Katalog": "App not in the catalog",
    "Kein Logo gefunden": "No logo found",
    "Kein Bild gesetzt": "No image set",
    "Änderung nicht gefunden": "Change not found",
    # Agent and group validation
    "Der Name muss 1 bis 60 Zeichen lang sein": (
        "The name must be between 1 and 60 characters long"
    ),
    "Die Kurzbeschreibung darf nicht leer sein": "The tagline must not be empty",
    "Die Kurzbeschreibung dieses Bots steht fest": "The tagline of this bot cannot be changed",
    "Unbekannter Anbieter": "Unknown provider",
    "Unbekannter Bot: {agent_id}": "Unknown bot: {agent_id}",
    "Der Titel darf nicht leer sein": "The title must not be empty",
    "Jeder Bot darf nur einmal im Gruppenchat sein.": (
        "Each bot can only be in the group chat once."
    ),
    "Der Gruppenchat braucht mindestens zwei Bots.": "The group chat needs at least two bots.",
    "Im Gruppenchat antwortet gerade ein Bot.": "A bot is currently replying in the group chat.",
    "Das ist dein letzter Bot. Leg zuerst einen neuen an.": (
        "This is your last bot. Create a new one first."
    ),
    "Der Agent arbeitet gerade": "The agent is currently working",
    "Der Agent antwortet in diesem Chat noch": "The agent is still replying in this chat",
    "Es gibt keine Antwort zum Neu-Erzeugen": "There is no answer to regenerate",
    "Denkaufwand wird von diesem Modell nicht unterstützt": (
        "Reasoning effort is not supported by this model"
    ),
    # Approvals
    "Diese Freigabe ist nicht mehr offen.": "This approval is no longer open.",
    "Nach einer Freigabe kann die Antwort nicht neu erzeugt werden.": (
        "The answer cannot be regenerated after an approval."
    ),
    "Eine geänderte Angabe hat nicht das richtige Format.": (
        "One of the changed details does not have the right format."
    ),
    "Das geht nur bei Aktionen in verbundenen Apps.": (
        "This only works for actions in connected apps."
    ),
    "Die Antwort darf nicht leer sein.": "The answer must not be empty.",
    "Wartet auf deine Freigabe.": "Waiting for your approval.",
    # Phone access
    "Auf diesem Server fehlt noch die Adresse fürs Handy. "
    "Führe dort den Installationsbefehl noch einmal aus.": (
        "This server has no address for phones yet. Run the install command there once more."
    ),
    "Tailscale ist auf diesem Gerät nicht installiert.": (
        "Tailscale is not installed on this device."
    ),
    "Tailscale ist auf diesem Gerät nicht verbunden. Öffne Tailscale und melde dich an.": (
        "Tailscale is not connected on this device. Open Tailscale and sign in."
    ),
    "Tailscale erlaubt das noch nicht. Führe einmal im Terminal aus: "
    "sudo tailscale set --operator=$USER": (
        "Tailscale does not allow this yet. Run once in a terminal: "
        "sudo tailscale set --operator=$USER"
    ),
    "Tailscale meldet einen Fehler: {detail}": "Tailscale reports an error: {detail}",
    "Schalte https in deinem Tailscale-Netz einmal ein.": (
        "Turn on https in your Tailscale network once."
    ),
    # Using another PC
    "Dieser Code stimmt nicht oder ist abgelaufen. Lass dir am anderen PC einen neuen zeigen.": (
        "This code is wrong or has expired. Let the other PC show you a new one."
    ),
    # Invitation links
    "Diesem Server fehlt noch die https-Adresse. "
    "Führe dort den Installationsbefehl noch einmal aus.": (
        "This server has no https address yet. Run the install command there once more."
    ),
    "Das ist kein Link von Tailscale. Er beginnt mit https://login.tailscale.com/.": (
        "This is not a Tailscale link. It starts with https://login.tailscale.com/."
    ),
    "Diese Einladung ist abgelaufen oder schon benutzt. Lass dir einen neuen Link schicken.": (
        "This invitation has expired or was already used. Ask for a new link."
    ),
    # Notifications
    "Wartet auf deine Freigabe:": "Waiting for your approval:",
    "Die Antwort hat nicht geklappt.": "The answer failed.",
    "Ist fertig.": "Is done.",
    "Diesen Browser unterstützen die Mitteilungen nicht.": (
        "Notifications do not support this browser."
    ),
    # Files and uploads
    "Datei konnte nicht gelesen werden": "The file could not be read",
    "Das Bild ist größer als 2 MB": "The image is larger than 2 MB",
    "Nur PNG, JPEG oder WebP werden unterstützt": "Only PNG, JPEG or WebP are supported",
    "Die Datei ist größer als 10 MB": "The file is larger than 10 MB",
    # Routines
    "Die Routine läuft gerade": "The routine is currently running",
    "Die {label}-Routine kann nur deaktiviert werden.": (
        "The {label} routine can only be disabled."
    ),
    "Name und Auftrag der {label}-Routine können nicht geändert werden.": (
        "The name and task of the {label} routine cannot be changed."
    ),
    "Keine neuen Notizen – nichts zu verdichten.": "No new notes – nothing to condense.",
    # Earlier wording, still stored in existing databases.
    "Buffer leer – nichts zu verdichten.": "Buffer empty – nothing to condense.",
    "Keine aktiven Ziele.": "No active goals.",
    "Der Bot arbeitet gerade an diesem Ziel.": "The bot is already working on this goal.",
    "Der Bot arbeitet gerade an seinen Zielen. Lösche es danach.": (
        "The bot is working on its goals right now. Delete it afterwards."
    ),
    "Das Ziel ist nicht aktiv.": "The goal is not active.",
    "Zu diesem Ziel ist keine Frage offen.": "This goal has no open question.",
    "Entscheide zuerst über die offene Freigabe. Danach kann der Bot weiterarbeiten.": (
        "Decide on the open approval first. The bot can continue after that."
    ),
    # Curator
    "Der Curator läuft gerade.": "The curator is currently running.",
    "Nichts Neues – kein Lauf nötig.": "Nothing new – no run needed.",
    "ohne Angabe": "not specified",
    "Gelöschter Bot": "Deleted bot",
    "Die Datei wurde seitdem geändert.": "The file has changed since then.",
    "Die Änderung wurde bereits rückgängig gemacht.": "The change has already been reverted.",
    # Article / MCP connection
    "Unter dieser Adresse antwortet kein MCP-Server.": ("No MCP server responds at this address."),
    "{name} ist gerade nicht erreichbar.": "{name} is currently unreachable.",
    "{name} verbindest du unten in der Liste mit einem Schlüssel.": (
        "Connect {name} with a key in the list below."
    ),
    "Bitte einen Namen für die App angeben": "Please enter a name for the app",
    # OAuth
    "Diese App bietet keine Anmeldung per MCP an.": "This app does not offer sign-in via MCP.",
    "Diese App erlaubt keine automatische Anmeldung neuer Programme.": (
        "This app does not allow automatic registration of new clients."
    ),
    "Registrierung bei der App fehlgeschlagen ({status_code}).": (
        "Registration with the app failed ({status_code})."
    ),
    "Anmeldung bei der App fehlgeschlagen ({status_code}).": (
        "Sign-in with the app failed ({status_code})."
    ),
    "Der Admin muss {name} zuerst einrichten.": "The admin has to set up {name} first.",
    "Anmeldung abgebrochen.": "Sign-in cancelled.",
    "{name} ist verbunden.": "{name} is connected.",
    "Im ersten Feld steht ein Schlüssel, der mit „{found}“ beginnt. Dort gehört der „Bot User "
    "OAuth Token“ hin, er beginnt mit „xoxb-“. Du findest ihn unter „Install App“ in der "
    "Slack-App, die du in Schritt 1 angelegt hast.": (
        "The first field holds a key that starts with “{found}”. It needs the “Bot User OAuth "
        "Token”, which starts with “xoxb-”. You find it under “Install App” in the Slack app you "
        "created in step 1."
    ),
    "Im zweiten Feld steht ein Schlüssel, der mit „{found}“ beginnt. Dort gehört der „App-Level "
    "Token“ hin, er beginnt mit „xapp-“. Du erzeugst ihn unter „Basic Information“ bei „App-Level "
    "Tokens“.": (
        "The second field holds a key that starts with “{found}”. It needs the “App-Level Token”, "
        "which starts with “xapp-”. You create it under “Basic Information” in “App-Level Tokens”."
    ),
    "Der Admin muss Slack zuerst einrichten.": "The admin has to set up Slack first.",
    "Der Admin deines Slack-Workspaces muss die Slack-App des Teams erst zulassen, zusammen mit "
    "den Bots, die sie anlegt.": (
        "The admin of your Slack workspace has to allow the team's Slack app first, together with "
        "the bots it creates."
    ),
    "Slack hat unvollständig geantwortet ({name} fehlt).": (
        "Slack sent an incomplete answer ({name} is missing)."
    ),
    "Der Slack-App des Teams fehlen vermutlich Rechte. Ergänze sie unter api.slack.com/apps bei "
    "„OAuth & Permissions“ als User Token Scopes: app_configurations:read, "
    "app_configurations:write und managed_apps:install. Installiere die App danach dort neu und "
    "versuche es hier noch einmal. Sind die Rechte schon da, nimm „Mit zwei Schlüsseln "
    "hinzufügen“.": (
        "The team's Slack app probably lacks permissions. Add them at api.slack.com/apps under "
        "“OAuth & Permissions” as User Token Scopes: app_configurations:read, "
        "app_configurations:write and managed_apps:install. Then reinstall the app there and try "
        "again here. If the permissions are already there, use “Add with two keys”."
    ),
    "Slack hat das Hinzufügen abgelehnt ({reason}). Klappt es wiederholt nicht, nimm „Mit zwei "
    "Schlüsseln hinzufügen“.": (
        "Slack refused to add the bot ({reason}). If it keeps failing, use “Add with two keys”."
    ),
    "Slack lehnt diesen Schlüssel ab: {key} ({reason}).": (
        "Slack rejects this key: {key} ({reason})."
    ),
    "Slack ist gerade nicht erreichbar.": "Slack cannot be reached right now.",
    # Knowledge documents
    "Die Datei ist kein gültiges PDF.": "The file is not a valid PDF.",
    "Die PDF-Datei konnte nicht gelesen werden.": "The PDF file could not be read.",
    "Kein Text gefunden – gescannte PDFs werden noch nicht unterstützt.": (
        "No text found – scanned PDFs are not supported yet."
    ),
    "Die Datei ist kein gültiges Word-Dokument.": "The file is not a valid Word document.",
    "Die Word-Datei konnte nicht gelesen werden.": "The Word file could not be read.",
    "Kein Text gefunden – die Datei enthält keinen lesbaren Text.": (
        "No text found – the file contains no readable text."
    ),
    "Kein Text gefunden – die Datei ist leer.": "No text found – the file is empty.",
    "Die Datei hat keinen Namen.": "The file has no name.",
    "Nur PDF, DOCX, TXT oder MD werden unterstützt.": ("Only PDF, DOCX, TXT or MD are supported."),
    "Die Datei ist größer als 20 MB.": "The file is larger than 20 MB.",
    # Agent builder
    "Der Entwurf konnte nicht erstellt werden. Bitte erneut versuchen.": (
        "The draft could not be created. Please try again."
    ),
    "Die Rückfragen konnten nicht erstellt werden. Bitte erneut versuchen.": (
        "The follow-up questions could not be created. Please try again."
    ),
    "Der Zielentwurf konnte nicht erstellt werden. Bitte erneut versuchen.": (
        "The goal draft could not be created. Please try again."
    ),
    "Der Skill konnte nicht entworfen werden. Bitte erneut versuchen.": (
        "The skill could not be drafted. Please try again."
    ),
    "In diesem Chat steht noch kein Ablauf.": "There is no workflow in this chat yet.",
    "Es gibt schon einen Skill mit diesem Namen.": "A skill with this name already exists.",
    "Skill nicht gefunden": "Skill not found",
    "Markenprofil muss ein JSON-Objekt sein": "Brand profile must be a JSON object",
    "colors und fonts müssen Listen sein": "colors and fonts must be lists",
    "Bitte beschreibe, was der Agent tun soll.": "Please describe what the agent should do.",
    "Die Beschreibung darf höchstens 2000 Zeichen lang sein.": (
        "The description can be at most 2000 characters long."
    ),
    "Eine Antwort darf höchstens 1000 Zeichen lang sein.": (
        "An answer can be at most 1000 characters long."
    ),
    # Providers
    "Modelle über die OpenCode-API mit deinem API-Schlüssel": (
        "Models via the OpenCode API with your API key"
    ),
    "Claude-Modelle mit einem API-Schlüssel von Anthropic": (
        "Claude models with an API key from Anthropic"
    ),
    "Gemini-Modelle mit einem API-Schlüssel aus Google AI Studio": (
        "Gemini models with an API key from Google AI Studio"
    ),
    "Dieser Schlüssel wurde abgelehnt. Bitte prüfe, ob er vollständig ist.": (
        "This key was rejected. Please check that it is complete."
    ),
    "Der Anbieter ist gerade nicht erreichbar. Bitte später erneut versuchen.": (
        "The provider cannot be reached right now. Please try again later."
    ),
    "Das Modell hat nicht geantwortet: {text}": "The model did not answer: {text}",
    "Der Zugangscode stimmt nicht.": "The access code is not correct.",
    "Das darf nur der Admin.": "Only the admin can do this.",
    "Das darf nur, wem der Bot gehört.": "Only the bot's owner can do this.",
    "Das darf nur ein Admin.": "Only an admin can do this.",
    "Das darf nur ein Admin oder wem alle Bots des Ziels gehören.": (
        "Only an admin or the owner of all bots of the goal can do this."
    ),
    "Person nicht gefunden": "Person not found",
    "Einladen geht nur, wenn der Agent auf einem Server läuft.": (
        "You can only invite people when the agent runs on a server."
    ),
    "Die Modellliste konnte nicht geladen werden. Bitte später erneut prüfen.": (
        "The model list could not be loaded. Please try again later."
    ),
    # Updates
    "Diese Harness lässt sich hier nicht aktualisieren.": "This harness cannot be updated here.",
    "Das Update läuft schon.": "The update is already running.",
    "Das Update wurde unterbrochen.": "The update was interrupted.",
    "Das Update beginnt nicht. Starte das Gerät neu, auf dem die Harness läuft.": (
        "The update does not begin. Restart the device the harness runs on."
    ),
    "Das Update ist fehlgeschlagen. Die bisherige Version läuft weiter.": (
        "The update failed. The previous version keeps running."
    ),
    "Die neue Version ist nicht gestartet. Die bisherige läuft weiter.": (
        "The new version did not start. The previous one keeps running."
    ),
    # Plans
    "GPT-Modelle mit einem API-Schlüssel von OpenAI": "GPT models with an API key from OpenAI",
    "ChatGPT-Abo": "ChatGPT plan",
    "GPT-Modelle über dein ChatGPT-Abo. Antworten und tägliche Läufe der Bots zählen auf dein "
    "Limit.": (
        "GPT models on your ChatGPT plan. Answers and daily runs of the bots count towards your "
        "limit."
    ),
    "Du bist nicht mehr bei ChatGPT angemeldet. Bitte melde dich in den Einstellungen unter "
    "„Modelle“ neu an.": (
        "You are no longer signed in to ChatGPT. Please sign in again in the settings under "
        "“Models”."
    ),
    "Die Anmeldung bei ChatGPT wurde abgebrochen.": "The ChatGPT sign-in was cancelled.",
    "Du hast der Nutzung deines ChatGPT-Abos nicht zugestimmt. Melde dich noch einmal an und setz "
    "dabei den Haken.": (
        "You did not agree to the use of your ChatGPT plan. Sign in again and tick the box."
    ),
    "Die Anmeldung bei ChatGPT hat nicht geklappt. Bitte versuche es noch einmal.": (
        "The ChatGPT sign-in did not work. Please try again."
    ),
    "Ein Abo darf nur eine Person nutzen. In einem Team brauchen die Bots einen API-Schlüssel.": (
        "Only one person may use a plan. In a team, the bots need an API key."
    ),
    "OpenAI hat dieses Konto abgelehnt. Melde dich noch einmal an. Klappt es dann nicht, darf es "
    "sein Abo nicht in anderen Programmen nutzen.": (
        "OpenAI refused this account. Sign in again. If that does not help, it may not use its "
        "plan in other apps."
    ),
    "Das Limit deines ChatGPT-Abos ist gerade erreicht. Wie viel übrig ist, steht in "
    "ChatGPT in den Einstellungen unter „Nutzung“.": (
        "You have reached the limit of your ChatGPT plan for now. ChatGPT shows what is left in "
        "its settings under “Usage”."
    ),
    "Mit diesem ChatGPT-Konto dürfen andere Programme das Abo nicht nutzen.": (
        "Other apps may not use the plan of this ChatGPT account."
    ),
    "Mit dem Claude-Abo geht das noch nicht. Dafür braucht es das ChatGPT-Abo oder einen "
    "API-Schlüssel.": (
        "This does not work with the Claude plan yet. It needs the ChatGPT plan or an API key."
    ),
    # Claude Code
    "Claude-Abo": "Claude plan",
    "immer das neueste": "always the latest",
    "Claude-Modelle über dein Abo, mit Claude Code auf diesem Gerät. "
    "Noch ohne Apps, Bilder, Fragen an andere Bots, Kurator und tägliche Arbeit an Zielen.": (
        "Claude models on your plan, with Claude Code on this device. "
        "Without apps, images, questions to other bots, the curator and daily work on goals for "
        "now."
    ),
    "Claude Code ist auf diesem Gerät nicht installiert. Die Anleitung steht auf "
    "code.claude.com/docs.": (
        "Claude Code is not installed on this device. You can find the instructions at "
        "code.claude.com/docs."
    ),
    "Claude Code ist nicht angemeldet. Öffne ein Terminal, starte „claude“ und melde dich mit "
    "„/login“ an.": (
        "Claude Code is not signed in. Open a terminal, start “claude” and sign in with “/login”."
    ),
    "Claude Code ist nicht mit einem Abo angemeldet. Die Antworten können extra Geld kosten.": (
        "Claude Code is not signed in with a plan. The answers may cost extra money."
    ),
    "Dieses Modell gibt es mit deinem Claude-Abo nicht. Bitte wähle ein anderes.": (
        "Your Claude plan does not have this model. Please choose another one."
    ),
    "Claude Code hat diesen Chat nicht mehr gespeichert. Bitte beginne einen neuen Chat.": (
        "Claude Code no longer has this chat. Please start a new chat."
    ),
    "Die tägliche Arbeit an Zielen geht mit dem Claude-Abo noch nicht. Bitte wähle für diesen Bot "
    "ein anderes Modell.": (
        "Daily work on goals does not work with the Claude plan yet. Please choose another model "
        "for this bot."
    ),
    # Agent engine errors and status lines
    "Kein gültiger API-Schlüssel. Bitte in den Einstellungen unter „Modelle“ eintragen.": (
        "No valid API key. Please enter it in the settings under “Models”."
    ),
    "Dein OpenCode-Schlüssel hat kein aktives Go-Abo. Abo prüfen oder OPENCODE_BASE_URL ändern.": (
        "Your OpenCode key does not have an active Go subscription. Check the subscription "
        "or change OPENCODE_BASE_URL."
    ),
    "Der Agent ist auf einen Fehler gestoßen: {app} antwortet nicht. "
    "Bitte versuche es später noch einmal.": (
        "The agent ran into an error: {app} is not responding. Please try again later."
    ),
    "Der Agent ist auf einen Fehler gestoßen: {text}": "The agent ran into an error: {text}",
    "Keine Antwort erhalten": "No answer received",
    "Keine Antwort erhalten.": "No answer received.",
    "Abgebrochen": "Cancelled",
    "Plant die nächsten Schritte": "Plans the next steps",
    "Liest eine Datei": "Reads a file",
    "Schreibt eine Datei": "Writes a file",
    "Aktualisiert eine Datei": "Updates a file",
    "Durchsucht Dateien": "Searches files",
    "Gibt eine Teilaufgabe ab": "Assigns a subtask",
    "Meldet eine Wissenslücke": "Reports a knowledge gap",
    "Meldet Fortschritt zu einem Ziel": "Reports progress on a goal",
    "Arbeitet": "Working",
    "Nutzt {name}": "Uses {name}",
    # Chat titles and status
    "Neuer Chat": "New chat",
    "Du kannst dieses Fenster schließen.": "You can close this window.",
    "Noch nicht begonnen.": "Not started yet.",
    # Brand profile role labels
    "Primärfarbe": "Primary color",
    "Sekundärfarbe": "Secondary color",
    "Akzent": "Accent",
    "Hintergrund": "Background",
    "Text": "Text",
    "Verlauf": "Gradient",
    "Headlines": "Headlines",
    "Fließtext": "Body text",
}

_PLACEHOLDER_RE = re.compile(r"(\{[A-Za-z_][A-Za-z0-9_]*\})")


def normalize_language(value: str | None) -> Language:
    """Return `en` only for a case-insensitive `en` header value, else `de`."""
    return "en" if isinstance(value, str) and value.strip().lower() == "en" else "de"


def language_from(request: Request) -> Language:
    """Read the UI language from the request's `X-UI-Language` header."""
    return normalize_language(request.headers.get(LANGUAGE_HEADER))


def _template_pattern(template: str) -> re.Pattern[str]:
    """Compile a German template with `{placeholder}` groups into an anchored regex."""
    parts = _PLACEHOLDER_RE.split(template)
    pattern = "".join(
        f"(?P<{part[1:-1]}>.+?)" if _PLACEHOLDER_RE.fullmatch(part) else re.escape(part)
        for part in parts
    )
    return re.compile(f"^{pattern}$", re.DOTALL)


_TEMPLATES: list[tuple[re.Pattern[str], str]] = [
    (_template_pattern(source), target)
    for source, target in GERMAN_TO_ENGLISH.items()
    if _PLACEHOLDER_RE.search(source)
]


def tr(text: str, language: str | None = DEFAULT_LANGUAGE) -> str:
    """Translate a known German interface text into `language`; unknown texts stay as they are."""
    if language != "en" or not text:
        return text
    exact = GERMAN_TO_ENGLISH.get(text)
    if exact is not None:
        return exact
    for pattern, target in _TEMPLATES:
        match = pattern.match(text)
        if match is not None:
            return target.format(**match.groupdict())
    return text


def localize_chat_title(title: str, language: str | None = DEFAULT_LANGUAGE) -> str:
    """Translate backend-generated chat titles while leaving user-written titles untouched."""
    if language != "en":
        return title
    if title == "Neuer Chat":
        return tr(title, language)
    prefix = "Routine: "
    if title.startswith(prefix):
        # "Routine" is the same word in English; the routine name stays unchanged.
        return prefix + title[len(prefix) :]
    return title


# Fehler sind auf Deutsch gespeichert und werden erst beim Anzeigen übersetzt.
def localize_message(
    item: dict[str, Any], language: str | None = DEFAULT_LANGUAGE
) -> dict[str, Any]:
    """Translate the error of a stored message for display."""
    if language != "en" or not item.get("error"):
        return item
    return {**item, "error": tr(str(item["error"]), language)}
