"""The routines every bot has from the start: Dreaming and Heartbeat."""

from harness_api.config import DEFAULT_HEARTBEAT_TIME
from harness_api.dreaming import DREAMING_KIND, DREAMING_NAME, DREAMING_PROMPT
from harness_api.heartbeat import HEARTBEAT_KIND, HEARTBEAT_NAME, heartbeat_prompt
from harness_api.store import Routine, Store

# Diese Routinen gehören zur App. Die Person kann sie nur verschieben oder ausschalten.
STANDARD_NAMES = {DREAMING_KIND: DREAMING_NAME, HEARTBEAT_KIND: HEARTBEAT_NAME}


def ensure_default_routines(
    store: Store,
    agent_id: str,
    dreaming_time: str,
    heartbeat_time: str = DEFAULT_HEARTBEAT_TIME,
) -> Routine:
    """Ensure an agent has exactly one Dreaming and one Heartbeat routine; return Dreaming."""
    existing = store.list_routines(agent_id)
    dreaming = next((routine for routine in existing if routine.kind == DREAMING_KIND), None)
    if dreaming is None:
        dreaming = store.create_routine(
            agent_id,
            name=DREAMING_NAME,
            kind=DREAMING_KIND,
            prompt=DREAMING_PROMPT,
            time=dreaming_time,
            enabled=True,
        )
    heartbeat = next((routine for routine in existing if routine.kind == HEARTBEAT_KIND), None)
    if heartbeat is None:
        store.create_routine(
            agent_id,
            name=HEARTBEAT_NAME,
            kind=HEARTBEAT_KIND,
            prompt=heartbeat_prompt(),
            time=heartbeat_time,
            enabled=True,
        )
    return dreaming


def daily_work_is_off(store: Store, agent_id: str) -> bool:
    """Return whether the owner has switched off the bot's daily work on its goals."""
    routines = store.list_routines(agent_id)
    return any(item.kind == HEARTBEAT_KIND and not item.enabled for item in routines)
