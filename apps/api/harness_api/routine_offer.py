"""Offering to do something every day: the `routine_anbieten` tool.

The bot notices recurring work on its own and offers to take it over. The offer is shown as a card
in the chat, and only the person's yes creates the routines. The person never has to know the word
"Routine".
"""

import json
from typing import Annotated, Any, Literal

from langchain.agents.middleware import InterruptOnConfig
from langchain.tools.tool_node import ToolCallRequest
from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field, StringConstraints, ValidationError, field_validator

from harness_api.routines import CUSTOM_KIND, ROUTINE_TITLE_PREFIX, TIME_PATTERN
from harness_api.store import Store

OFFER_TOOL_NAME = "routine_anbieten"
OFFER_DESCRIPTION = (
    "Bietet der Person an, eine Aufgabe ab jetzt jeden Tag von allein zu erledigen. Nur für "
    "Tägliches, nie für Wöchentliches oder einmalige Termine und Erinnerungen. Die Person "
    "sieht eine Karte mit Ja und Nein. Erst nach ihrem Ja wird es eingerichtet. Mehrmals täglich "
    "geht mit mehreren Uhrzeiten in einem Aufruf."
)
ONLY_DAILY = (
    "Nur Tägliches ist möglich. Sage der Person ehrlich, dass das nicht geht, und biete nichts "
    "Tägliches als Ersatz an."
)
OFFER_PROMPT = (
    "## Wiederkehrendes anbieten\n\n"
    "Du kannst Aufgaben jeden Tag zu festen Uhrzeiten von allein erledigen. Viele wissen das "
    "nicht, deshalb erkennst du selbst, wo es hilft, und bietest es mit `routine_anbieten` an:\n"
    "- Die Person möchte etwas täglich oder mehrmals täglich haben.\n"
    "- In deinen Anweisungen steht eine tägliche Aufgabe, die noch nicht eingerichtet ist.\n"
    "- Die Person bittet zum wiederholten Mal um dasselbe, und jeden Tag wäre es nützlich.\n\n"
    "Bittet die Person auch jetzt um ein Ergebnis, schreib es zuerst vollständig in deine "
    "Antwort und rufe erst danach das Tool auf. Biete höchstens eine Sache pro Antwort an. Nennt "
    "niemand eine Uhrzeit, schlage eine passende vor, statt zu fragen. Schreib vor dem Aufruf "
    "genau einen einfachen Satz als Angebot, etwa: „Das kann ich dir auch jeden Morgen "
    "schicken.“ Es ist noch nichts beschlossen, schreib also nicht, dass du es ab jetzt machst. "
    "Frage nicht zusätzlich im Text um Erlaubnis, das macht die Karte. Die Wörter „Routine“, "
    "„Karte“, „Tool“ und „einrichten“ kommen darin nicht vor. Stimmt die Person im Text zu, "
    "statt zu klicken, rufe das Tool noch einmal auf und bitte sie, auf Ja zu klicken. "
    "Geht sie nicht darauf ein, biete es in diesem Gespräch nicht noch einmal an.\n\n"
    "Wöchentliches, andere Abstände und einmalige Erinnerungen gehen nicht. Möchte jemand so "
    "etwas, sage das ehrlich, hilf mit dem, was du jetzt gleich tun kannst, und biete nichts "
    "Tägliches als Ersatz an, weder mit dem Tool noch im Text. "
    "Ändern, ausschalten und löschen kann die Person es selbst: beim Bot unter „Routinen“."
)

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Time = Annotated[str, StringConstraints(strip_whitespace=True, pattern=TIME_PATTERN)]


class RoutineOffer(BaseModel):
    """Arguments of the routine_anbieten tool."""

    # Der Bot muss sich hier festlegen. Sonst macht er aus „jeden Montag“ gern etwas Tägliches.
    rhythmus: Literal["taeglich", "woechentlich", "einmalig", "anderer"] = Field(
        description=(
            "Wie oft die Person es wirklich haben möchte: „jeden Montag“ ist woechentlich, "
            "„morgen um 9“ ist einmalig. Nur taeglich ist möglich, auch mehrmals am Tag."
        )
    )
    name: Annotated[Text, Field(max_length=50)] = Field(
        description="Kurzer Name in einfachen Worten, z. B. „Bericht zu den Wettbewerbern“."
    )
    beschreibung: Annotated[Text, Field(max_length=300)] = Field(
        description="Ein einfacher Satz für die Person in Du-Form: was sie jedes Mal bekommt."
    )
    auftrag: Annotated[Text, Field(max_length=4000)] = Field(
        description=(
            "Der vollständige Auftrag an dich selbst für jeden Lauf. Du siehst dann weder diesen "
            "Chat noch frühere Ergebnisse, nenne deshalb alles Nötige: Thema, Namen, Quellen, "
            "Umfang und Form. Soll sich nichts wiederholen oder nur Neues vorkommen, gehört dazu, "
            "frühere Ergebnisse in einer Datei unter /entwuerfe/ zu lesen und das neue dort zu "
            "ergänzen. Niemand liest mit, also ohne Rückfragen."
        )
    )
    uhrzeiten: Annotated[list[Time], Field(min_length=1, max_length=6)] = Field(
        description='Uhrzeiten als HH:MM in deutscher Zeit, z. B. ["08:00", "16:00"].'
    )

    @field_validator("rhythmus")
    @classmethod
    def _only_daily(cls, value: str) -> str:
        if value != "taeglich":
            raise ValueError(ONLY_DAILY)
        return value


# Unbrauchbare Angaben sollen nicht erst nach dem Ja der Person auffallen. Dann hält nichts an, das
# Tool lehnt sie ab, und der Bot verbessert sie.
def _is_usable(request: ToolCallRequest) -> bool:
    """Return whether an offer can be shown to the person."""
    try:
        RoutineOffer.model_validate(request.tool_call["args"])
    except ValidationError:
        return False
    return True


# Bei mehreren Uhrzeiten steht die Uhrzeit im Namen, damit man die Routinen auseinanderhält.
def _routine_name(name: str, time: str, times: list[str]) -> str:
    """Return the name of the routine for one of the offered times."""
    return name if len(set(times)) == 1 else f"{name} ({time})"


class RoutineOffers:
    """What one bot may offer its owner: the tool, its card and what is already settled."""

    pause = InterruptOnConfig(
        allowed_decisions=["approve", "reject", "respond"],
        when=_is_usable,
    )

    def __init__(self, store: Store, agent_id: str) -> None:
        """Offer routines of this bot."""
        self.store = store
        self.agent_id = agent_id

    # Der Bot sieht in jedem Chat, was schon läuft und was er schon angeboten hat. Sonst fragt er in
    # jedem neuen Chat dasselbe.
    def prompt(self) -> str:
        """Return when to offer something, and what not to offer again."""
        running = [
            routine
            for routine in self.store.list_routines(self.agent_id)
            if routine.kind == CUSTOM_KIND
        ]
        parts = [OFFER_PROMPT]
        if running:
            lines = [
                f"- {routine.name}, täglich {routine.time} Uhr"
                + ("" if routine.enabled else " (von der Person ausgeschaltet)")
                for routine in running
            ]
            heading = "Das ist schon eingerichtet, biete es nicht noch einmal an:"
            parts.append("\n".join([heading, *lines]))
        if settled := self._settled({routine.name for routine in running}):
            heading = (
                "Das hast du schon angeboten, und es läuft nicht: Die Person wollte es nicht oder "
                "hat es beendet. Biete es nur wieder an, wenn sie selbst danach fragt:"
            )
            parts.append("\n".join([heading, *settled]))
        return "\n\n".join(parts)

    # Ein Nein kann auch getippt sein, und eine angenommene Aufgabe kann wieder gelöscht sein.
    # Beides zählt wie ein Klick auf Nein.
    def _settled(self, running: set[str]) -> list[str]:
        """Return the answered offers that are not running, without repeats."""
        lines = []
        for card in self.store.approvals():
            if card["agent_id"] != self.agent_id or card["tool"] != OFFER_TOOL_NAME:
                continue
            args = {arg["name"]: arg["value"] for arg in card["args"]}
            times = json.loads(args["uhrzeiten"])
            names = {_routine_name(args["name"], time, times) for time in times}
            if card["status"] != "pending" and not names & running:
                lines.append(f"- {args['name']}: {args['beschreibung']}")
        return list(dict.fromkeys(lines))

    def tool(self) -> BaseTool:
        """Return the tool; it runs only after the person's yes."""

        def routine_anbieten(
            rhythmus: str, name: str, beschreibung: str, auftrag: str, uhrzeiten: list[str]
        ) -> str:
            """Create one routine per time after the person agreed."""
            del rhythmus, beschreibung  # Nur zum Prüfen und für die Karte.
            return self._create(name, auftrag, sorted(set(uhrzeiten)))

        args_schema: Any = RoutineOffer
        return StructuredTool.from_function(
            func=routine_anbieten,
            name=OFFER_TOOL_NAME,
            description=OFFER_DESCRIPTION,
            args_schema=args_schema,
        )

    # Eine Routine läuft einmal am Tag, für jede Uhrzeit entsteht deshalb eine eigene. Alle
    # schreiben in denselben Chat, damit die Person nur an einer Stelle nachsieht.
    def _create(self, name: str, task: str, times: list[str]) -> str:
        """Create the routines with one shared chat and tell the bot what happens now."""
        chat = self.store.create_chat(self.agent_id)
        title = f"{ROUTINE_TITLE_PREFIX}{name}"
        self.store.rename_chat(chat.id, title)
        for time in times:
            self.store.create_routine(
                self.agent_id,
                name=_routine_name(name, time, times),
                kind=CUSTOM_KIND,
                prompt=task,
                time=time,
                chat_id=chat.id,
            )
        return (
            f"Die Person hat Ja gesagt. Du erledigst das ab jetzt täglich um {', '.join(times)} "
            f"Uhr. Die Ergebnisse stehen im Chat „{title}“. Bestätige das "
            "in einem kurzen Satz. Hat die Person vorher um ein Ergebnis gebeten und du hast es noch "
            "nicht geliefert, liefere es jetzt."
        )
