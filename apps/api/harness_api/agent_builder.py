"""Draft new custom agents with a chat model: follow-up questions, instructions and goals.

The builder uses the same OpenCode chat-model construction as the agent engine, with
model id `settings.builder_model` (`HARNESS_BUILDER_MODEL`, default `deepseek-v4.1-flash`).
Tests inject a fake model factory; no real model is called.
"""

import json
import logging
import re
import uuid
from collections.abc import Callable
from typing import TypeVar

from fastapi import HTTPException
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage
from pydantic import BaseModel, Field, field_validator

from harness_api.config import Settings, load_settings
from harness_api.engine.deep_agents import opencode_model
from harness_api.goals import GoalInput
from harness_api.standard_instructions import with_standard_sections

logger = logging.getLogger(__name__)

MAX_DESCRIPTION_CHARS = 2000
MAX_ANSWER_CHARS = 1000
MAX_QUESTIONS = 4
MIN_QUESTIONS = 2
DRAFT_ERROR = "Der Entwurf konnte nicht erstellt werden. Bitte erneut versuchen."
QUESTIONS_ERROR = "Die Rückfragen konnten nicht erstellt werden. Bitte erneut versuchen."

# Fixed palette of eight colours offered for new agents (kept in sync with NewAgentDialog).
PALETTE = (
    "#2563eb",
    "#16a34a",
    "#c026d3",
    "#dc2626",
    "#d97706",
    "#0891b2",
    "#7c3aed",
    "#db2777",
)

Models = Callable[[str, str, str | None], BaseChatModel]
ModelT = TypeVar("ModelT", bound=BaseModel)

QUESTIONS_SYSTEM = """Du hilfst beim Einrichten eines neuen Bots in einem Marketing-Team.
Stelle 2 bis 4 kurze Rückfragen auf Deutsch, die Rolle, Zielgruppe, Tonalität, gewünschte
Ergebnisse und Grenzen klären. Eine der Rückfragen muss immer klären, was der Bot langfristig
erreichen soll und woran man erkennt, dass es erledigt ist. Frage nur, was die Beschreibung
noch offen lässt, und wiederhole nicht, was dort schon steht. Antworte ausschließlich mit
gültigem JSON:
{"questions": ["Frage 1", "Frage 2"]}"""

DRAFT_SYSTEM = """Du entwirfst einen neuen Bot für ein Marketing-Team und antwortest auf Deutsch.
Erstelle genau diese Felder und antworte ausschließlich mit gültigem JSON in diesem Format:
{"name": "...", "tagline": "...", "color": "#...",
 "suggestions": ["...", "...", "..."], "instructions": "# ...",
 "goals": [{"title": "...", "desired_outcome": "...", "next_step": "..."}]}

Regeln:
- name: kurzer Name wie "Newsletter-Agent", höchstens 60 Zeichen.
- tagline: sehr kurze Kurzbeschreibung, höchstens 60 Zeichen.
- color: genau eine dieser Farben: FARBEN.
- suggestions: genau 3 kurze Beispielaufträge auf Deutsch.
- instructions: vollständige Anweisungen für die Datei instructions.md auf Deutsch im Stil der
  vorhandenen Agenten: Überschrift "# <Name>", kurze Rolle ("Du bist ..."), danach die
  Abschnitte "## Aufgaben", "## Arbeitsweise", "## Ausgabeformat" und "## Grenzen" mit
  knappen Aufzählungen. Schreibe auf keinen Fall einen Abschnitt "Gedächtnis" oder
  "Memory" und keine Hinweise zum Merken oder Speichern von Gelerntem; das Gedächtnis
  liegt woanders und die Unternehmensregeln werden separat geladen.
- goals: 1 bis 3 Objekte mit "title" (höchstens 120 Zeichen), "desired_outcome" (höchstens
  1000 Zeichen) und "next_step" (höchstens 500 Zeichen), alle nicht leer, abgeleitet aus der
  Beschreibung und den Antworten. title ist das langfristige Ziel, desired_outcome das
  gewünschte Endergebnis inklusive klarer, prüfbarer Abschlusskriterien und next_step der erste
  konkrete Schritt.
Leere Antworten auf Rückfragen bedeuten: triff sinnvolle Annahmen."""


class AgentDraft(BaseModel):
    """Draft fields for a new agent, returned by the builder model."""

    name: str = Field(min_length=1, max_length=60)
    tagline: str = Field(min_length=1, max_length=60)
    color: str = Field(min_length=7, max_length=7)
    suggestions: list[str] = Field(min_length=3, max_length=3)
    instructions: str = Field(min_length=1, max_length=50_000)
    goals: list[GoalInput] = Field(min_length=1, max_length=3)

    @field_validator("name", "tagline")
    @classmethod
    def _one_line(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            msg = "value must not be empty"
            raise ValueError(msg)
        return cleaned

    @field_validator("color")
    @classmethod
    def _palette_color(cls, value: str) -> str:
        color = value.strip().lower()
        if color not in PALETTE:
            msg = "color must be one of the palette colours"
            raise ValueError(msg)
        return color

    @field_validator("suggestions")
    @classmethod
    def _clean_suggestions(cls, values: list[str]) -> list[str]:
        cleaned = [" ".join(value.split()) for value in values]
        if any(not value or len(value) > 200 for value in cleaned):
            msg = "suggestions must be non-empty and at most 200 characters"
            raise ValueError(msg)
        return cleaned

    @field_validator("instructions")
    @classmethod
    def _markdown(cls, value: str) -> str:
        text = value.strip()
        if not text:
            msg = "instructions must not be empty"
            raise ValueError(msg)
        return text


class _QuestionList(BaseModel):
    """Follow-up questions returned by the builder model."""

    questions: list[str] = Field(min_length=MIN_QUESTIONS, max_length=MAX_QUESTIONS)

    @field_validator("questions")
    @classmethod
    def _clean(cls, values: list[str]) -> list[str]:
        cleaned = [" ".join(value.split()) for value in values]
        if any(not value or len(value) > 300 for value in cleaned):
            msg = "questions must be non-empty and at most 300 characters"
            raise ValueError(msg)
        return cleaned


class AgentBuilder:
    """Ask the builder model for follow-up questions and a draft instructions.md with goals."""

    def __init__(self, settings: Settings, model_factory: Models | None = None) -> None:
        """Create the builder.

        Args:
            settings: Supplies `builder_model` and the OpenCode connection.
            model_factory: Builds a chat model for a model id, session id and effort;
                tests inject a fake model here.

        """
        self.settings = settings
        self.model_factory = model_factory or (
            lambda model_id, session_id, effort: opencode_model(
                settings, model_id, session_id, effort
            )
        )

    def _model(self) -> BaseChatModel:
        """Build a builder chat model with its own builder session id."""
        session = f"agent-builder-{uuid.uuid4().hex}"
        return self.model_factory(self.settings.builder_model, session, None)

    def _complete(self, messages: list[BaseMessage], schema: type[ModelT], error: str) -> ModelT:
        """Ask for strict JSON and validate it, retrying once before a clean 502."""
        prompt = list(messages)
        for attempt in (1, 2):
            try:
                reply = self._model().invoke(prompt)
                data = parse_json(str(reply.content))
                return schema.model_validate(data)
            except Exception as failure:  # noqa: BLE001 - model and JSON errors become a 502
                logger.warning(
                    "Agent builder attempt %d failed: %s", attempt, type(failure).__name__
                )
                prompt = [
                    *messages,
                    HumanMessage(
                        content=(
                            "Deine vorige Antwort war kein gültiges JSON nach dem geforderten "
                            "Format. Antworte erneut ausschließlich mit gültigem JSON."
                        )
                    ),
                ]
        raise HTTPException(502, error)

    def follow_up_questions(self, description: str) -> list[str]:
        """Return 2 to 4 short German questions that clarify the described agent."""
        text = _clean_description(description)
        result = self._complete(
            [SystemMessage(content=QUESTIONS_SYSTEM), HumanMessage(content=text)],
            _QuestionList,
            QUESTIONS_ERROR,
        )
        return result.questions

    def draft_agent(self, description: str, answers: list[dict[str, str]]) -> AgentDraft:
        """Return a draft name, tagline, colour, suggestions, instructions.md text and goals."""
        text = _clean_description(description)
        rendered = _render_answers(answers)
        system = DRAFT_SYSTEM.replace("FARBEN", ", ".join(PALETTE))
        prompt = (
            "Beschreibung des Nutzers:\n"
            f"<Beschreibung>\n{text}\n</Beschreibung>\n\n"
            f"Antworten auf Rückfragen:\n{rendered}"
        )
        draft = self._complete(
            [SystemMessage(content=system), HumanMessage(content=prompt)], AgentDraft, DRAFT_ERROR
        )
        return draft.model_copy(update={"instructions": with_standard_sections(draft.instructions)})


def follow_up_questions(description: str, *, builder: AgentBuilder | None = None) -> list[str]:
    """Ask the builder model for 2 to 4 German follow-up questions about a description."""
    return (builder or AgentBuilder(load_settings())).follow_up_questions(description)


def draft_agent(
    description: str, answers: list[dict[str, str]], *, builder: AgentBuilder | None = None
) -> AgentDraft:
    """Ask the builder model for a draft of a new agent."""
    return (builder or AgentBuilder(load_settings())).draft_agent(description, answers)


def parse_json(text: str) -> object:
    """Parse strict JSON, accepting one surrounding Markdown code fence."""
    cleaned = text.strip()
    fenced = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fenced:
        cleaned = fenced.group(1).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            raise
        return json.loads(cleaned[start : end + 1])


def _clean_description(description: str) -> str:
    """Validate the length of the user's description and return it trimmed."""
    text = description.strip()
    if not text:
        raise HTTPException(422, "Bitte beschreibe, was der Agent tun soll.")
    if len(text) > MAX_DESCRIPTION_CHARS:
        raise HTTPException(422, "Die Beschreibung darf höchstens 2000 Zeichen lang sein.")
    return text


def _render_answers(answers: list[dict[str, str]]) -> str:
    """Format the answered follow-up questions for the draft prompt."""
    lines = []
    for item in answers:
        question = str(item.get("question", "")).strip()
        answer = str(item.get("answer", "")).strip()
        if len(answer) > MAX_ANSWER_CHARS:
            raise HTTPException(422, "Eine Antwort darf höchstens 1000 Zeichen lang sein.")
        if not question:
            continue
        lines.append(f"- {question}\n  Antwort: {answer or '(keine Angabe – triff eine Annahme)'}")
    return "\n".join(lines) or "(keine Rückfragen)"
