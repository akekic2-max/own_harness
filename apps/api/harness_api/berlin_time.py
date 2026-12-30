"""Times of day and dates in German time, shared by everything that runs daily."""

import re
from datetime import datetime
from zoneinfo import ZoneInfo

# Alle Uhrzeiten in der App meinen deutsche Zeit, egal wo der Server steht. Was eine gültige Uhrzeit
# ist, steht im Server nur hier, damit Routinen, Kurator und Einstellungen dieselbe Regel nutzen.
BERLIN = ZoneInfo("Europe/Berlin")
TIME_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
_TIME_RE = re.compile(TIME_PATTERN)


def parse_time(value: str) -> tuple[int, int] | None:
    """Return hour and minute of a valid HH:MM time, or None."""
    text = value.strip()
    if _TIME_RE.fullmatch(text) is None:
        return None
    hour, minute = text.split(":")
    return int(hour), int(minute)


def to_berlin(moment: datetime) -> datetime:
    """Return a datetime in Europe/Berlin, treating naive values as local Berlin time."""
    return moment.astimezone(BERLIN) if moment.tzinfo else moment.replace(tzinfo=BERLIN)
