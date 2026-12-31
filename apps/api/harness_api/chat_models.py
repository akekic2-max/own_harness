"""Build the chat model of any provider."""

from langchain_anthropic import ChatAnthropic
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_openai import ChatOpenAI

from harness_api.chatgpt_login import NOT_FOR_TEAMS, ChatGPTLogin, ChatGPTLoginError
from harness_api.chatgpt_model import plan_model
from harness_api.claude_model import ClaudeCodeModel
from harness_api.config import Settings
from harness_api.model_access import (
    ANTHROPIC,
    CHATGPT,
    CLAUDE_CODE,
    GEMINI,
    OPENAI,
    OPENCODE,
    PLANS,
    ModelAccess,
    ModelRef,
)
from harness_api.people import People

USER_AGENT = "marketing-harness/0.1"
# Ohne Angabe bricht Claude lange Antworten nach 4096 Tokens ab.
ANTHROPIC_MAX_TOKENS = 16_000
# Vorauswahl im Onboarding und Modell für „Standard“, wenn der Anbieter nicht der gewählte ist.
RECOMMENDED = {
    ANTHROPIC: "claude-sonnet-5-6",
    CHATGPT: "gpt-6.2-sol",
    CLAUDE_CODE: "sonnet",
    GEMINI: "gemini-flash-latest",
    OPENAI: "gpt-6.2-sol",
}


# Über ein Abo darf nur fragen, wem es gehört. Claude Code läuft unter der Anmeldung am eigenen
# Gerät, auf einem Server gibt es die nicht.
def offers_claude(settings: Settings) -> bool:
    """Return whether this agent serves one person on their own device."""
    return settings.access_code is None


# OpenAI erlaubt auch einen eigenen Server, solange ihn sonst niemand nutzt. Mit der ersten
# Einladung ins Team endet das, darum wird vor jeder Antwort neu nachgesehen.
def offers_chatgpt(settings: Settings) -> bool:
    """Return whether nobody else could ask on this person's ChatGPT plan."""
    people = People(settings.data_dir / "harness.sqlite", "", settings.access_code)
    return people.is_alone()


def offered_plans(settings: Settings) -> list[str]:
    """Return the plans this agent may use."""
    checks = {CHATGPT: offers_chatgpt, CLAUDE_CODE: offers_claude}
    return [plan for plan in PLANS if checks[plan](settings)]


# Claude Code sagt erst beim Antworten, ob die Anmeldung noch gilt. Hier zählt nur, dass es zur Wahl
# steht.
def is_connected(settings: Settings, provider: str) -> bool:
    """Return whether bots can use this provider: a saved key or a plan."""
    if provider in PLANS and provider not in offered_plans(settings):
        return False
    if provider == CLAUDE_CODE:
        return True
    if provider == CHATGPT:
        return ChatGPTLogin(settings).exists()
    return ModelAccess(settings).key(provider) is not None


# Welches Modell gilt, wenn ein Bot kein eigenes hat: die Wahl aus dem Onboarding, sonst das
# bisherige OpenCode-Modell aus der .env.
def default_model(settings: Settings, opencode_model: str) -> ModelRef:
    """Return the onboarding's choice, or the given OpenCode model."""
    return ModelAccess(settings).default_model() or ModelRef(OPENCODE, opencode_model)


# „Standard“ bei einem bestimmten Anbieter.
def provider_default(settings: Settings, provider: str) -> str:
    """Return the model id a provider uses when a bot names none."""
    chosen = default_model(settings, settings.agent_model)
    if chosen.provider == provider:
        return chosen.model
    return RECOMMENDED.get(provider, settings.agent_model)


# Hilfsaufgaben (neuer Bot, Markenprofil) nutzen bei OpenCode weiter ihr eigenes, günstiges Modell.
# Bei anderen Anbietern gibt es dieses Modell nicht, dort gilt das Standardmodell.
def helper_model(settings: Settings) -> ModelRef:
    """Return the model for drafting bots and brand profiles."""
    chosen = default_model(settings, settings.builder_model)
    return chosen if chosen.provider != OPENCODE else ModelRef(OPENCODE, settings.builder_model)


def chat_model(
    settings: Settings, choice: ModelRef, thread_id: str, effort: str | None = None
) -> BaseChatModel:
    """Build a chat model with the provider's saved key or the person's plan."""
    if choice.provider == CLAUDE_CODE:
        return ClaudeCodeModel(model=choice.model)
    if choice.provider == CHATGPT:
        if not offers_chatgpt(settings):
            raise ChatGPTLoginError(NOT_FOR_TEAMS)
        login = ChatGPTLogin(settings)
        return plan_model(settings.openai_url, choice.model, login.access_token)
    access = ModelAccess(settings)
    key = access.key(choice.provider)
    if not key:
        msg = f"API key for {choice.provider} is not set"
        raise RuntimeError(msg)
    if choice.provider == ANTHROPIC:
        return ChatAnthropic(
            model=choice.model, api_key=key, max_tokens=ANTHROPIC_MAX_TOKENS, streaming=True
        )
    if choice.provider == GEMINI:
        return ChatGoogleGenerativeAI(model=choice.model, google_api_key=key, streaming=True)
    if choice.provider == OPENAI:
        return ChatOpenAI(
            model=choice.model,
            base_url=settings.openai_url,
            api_key=key,
            streaming=True,
            use_responses_api=True,
        )
    options = {"reasoning_effort": effort} if effort else {}
    return ChatOpenAI(
        model=choice.model,
        base_url=access.opencode_url(),
        api_key=key,
        streaming=True,
        default_headers={"User-Agent": USER_AGENT, "x-opencode-session": thread_id},
        **options,
    )
