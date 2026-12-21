"""Reporting knowledge gaps: the `wissen_melden` tool for team bots.

Bots never write company knowledge themselves. When knowledge is missing, wrong or
contradictory they report it with this tool; the curator reviews the open reports on its
next run and maintains `/wissen/` on its own.
"""

from typing import Any

from langchain_core.tools import BaseTool, StructuredTool
from pydantic import BaseModel, Field

from harness_api.store import Store

FLAG_TOOL_NAME = "wissen_melden"
FLAG_KINDS = ("fehlt", "falsch", "widerspruch")
TOPIC_MAX_CHARS = 120
TEXT_MAX_CHARS = 2000
FLAG_DESCRIPTION = (
    "Melde dem Wissenspfleger (Curator) eine Lücke, einen Fehler oder einen Widerspruch im "
    "Firmenwissen unter /wissen/. 'art' ist fehlt, falsch oder widerspruch. 'thema' ist ein "
    "kurzes Stichwort (1 bis 120 Zeichen), 'beschreibung' erklärt das Problem (1 bis 2000 "
    "Zeichen). 'vorschlag' und 'quelle' sind optional (je höchstens 2000 Zeichen). Du änderst "
    "/wissen/ nicht selbst; der Curator prüft die Meldung beim nächsten Lauf."
)


class FlagArgs(BaseModel):
    """Arguments of the wissen_melden tool."""

    art: str = Field(description="Art der Meldung: fehlt, falsch oder widerspruch.")
    thema: str = Field(description="Kurzes Thema der Meldung, 1 bis 120 Zeichen.")
    beschreibung: str = Field(description="Was fehlt, falsch oder widersprüchlich ist, max. 2000.")
    vorschlag: str | None = Field(
        default=None, description="Optionaler Vorschlag, wie das Wissen lauten sollte."
    )
    quelle: str | None = Field(
        default=None, description="Optionale Quelle, z. B. Dokument, Chat oder Meldung."
    )


def _failed(reason: str) -> str:
    """Return the tool result shown when a report could not be stored."""
    return f"Meldung nicht gespeichert: {reason}"


def _optional(value: str | None) -> str | None:
    """Return a stripped optional text, or None when it is blank."""
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def report_flag(
    store: Store,
    agent_id: str,
    *,
    art: str,
    thema: str,
    beschreibung: str,
    vorschlag: str | None = None,
    quelle: str | None = None,
) -> str:
    """Validate one report, store it and return the tool result text."""
    kind = art.strip().lower()
    if kind not in FLAG_KINDS:
        return _failed(f"Die Art muss {', '.join(FLAG_KINDS)} sein.")
    topic = thema.strip()
    if not 1 <= len(topic) <= TOPIC_MAX_CHARS:
        return _failed(f"Das Thema muss 1 bis {TOPIC_MAX_CHARS} Zeichen lang sein.")
    description = beschreibung.strip()
    if not 1 <= len(description) <= TEXT_MAX_CHARS:
        return _failed(f"Die Beschreibung muss 1 bis {TEXT_MAX_CHARS} Zeichen lang sein.")
    suggestion = _optional(vorschlag)
    if suggestion is not None and len(suggestion) > TEXT_MAX_CHARS:
        return _failed(f"Der Vorschlag darf höchstens {TEXT_MAX_CHARS} Zeichen lang sein.")
    source = _optional(quelle)
    if source is not None and len(source) > TEXT_MAX_CHARS:
        return _failed(f"Die Quelle darf höchstens {TEXT_MAX_CHARS} Zeichen lang sein.")
    flag = store.create_flag(
        agent_id,
        kind=kind,
        topic=topic,
        description=description,
        suggestion=suggestion,
        source=source,
    )
    return f"Meldung #{flag.id} gespeichert. Der Curator prüft sie beim nächsten Lauf."


def build_flag_tool(agent_id: str, store: Store) -> BaseTool:
    """Create the wissen_melden tool bound to the reporting bot and the store."""

    def wissen_melden(
        art: str,
        thema: str,
        beschreibung: str,
        vorschlag: str | None = None,
        quelle: str | None = None,
    ) -> str:
        """Report a knowledge gap, error or contradiction to the curator."""
        return report_flag(
            store,
            agent_id,
            art=art,
            thema=thema,
            beschreibung=beschreibung,
            vorschlag=vorschlag,
            quelle=quelle,
        )

    args_schema: Any = FlagArgs
    return StructuredTool.from_function(
        func=wissen_melden,
        name=FLAG_TOOL_NAME,
        description=FLAG_DESCRIPTION,
        args_schema=args_schema,
    )
