"""Settings of this installation and the environment its programs run in."""

import os

from harness_device.places import HOME, SETTINGS, UPDATE_REQUEST, UPDATE_STATUS, write

DEFAULTS = {"HARNESS_PORT": "8000", "HARNESS_WEB_PORT": "3000", "HARNESS_REF": "main"}
_HEADER = "# Einstellungen der Harness. Nach einer Änderung den Installationsbefehl neu ausführen."


def read() -> dict[str, str]:
    """Return the saved settings on top of the defaults."""
    lines = SETTINGS.read_text(encoding="utf-8").splitlines() if SETTINGS.is_file() else []
    pairs = (line.partition("=") for line in lines if "=" in line and not line.startswith("#"))
    return DEFAULTS | {key.strip(): value.strip() for key, _, value in pairs}


# Was beim Installieren in der Umgebung steht, gilt auch für spätere Updates, zum Beispiel ein
# anderer Port. Eigene Zeilen in der Datei bleiben erhalten.
def save_from_environment() -> dict[str, str]:
    """Keep ports and source given to the install command; return all settings."""
    given = {key: os.environ[key] for key in DEFAULTS if os.environ.get(key)}
    values = read() | given
    save(values)
    return values


def save(values: dict[str, str]) -> None:
    """Write all settings."""
    write(SETTINGS, "\n".join([_HEADER, *(f"{k}={v}" for k, v in values.items())]) + "\n")
    # Hier können auch Schlüssel stehen.
    SETTINGS.chmod(0o600)


def tool_environment() -> dict[str, str]:
    """Return the environment for uv and npm; everything they load stays in our folder."""
    env = {key: value for key, value in os.environ.items() if key != "VIRTUAL_ENV"}
    return env | {
        "UV_CACHE_DIR": str(HOME / "cache"),
        "UV_PYTHON_INSTALL_DIR": str(HOME / "python"),
        "UV_PYTHON_PREFERENCE": "only-managed",
        "electron_config_cache": str(HOME / "cache" / "electron"),
        "NEXT_TELEMETRY_DISABLED": "1",
        "PYTHONUTF8": "1",
    }


def app_environment() -> dict[str, str]:
    """Return the environment for agent and interface."""
    values = read()
    return (
        tool_environment()
        | values
        | {
            "HARNESS_WEB_ORIGIN": web_url(values),
            "NEXT_PUBLIC_API_URL": api_url(values),
            "HARNESS_UPDATE_REQUEST": str(UPDATE_REQUEST),
            "HARNESS_UPDATE_STATUS": str(UPDATE_STATUS),
        }
    )


def api_url(values: dict[str, str]) -> str:
    """Return the address of the agent."""
    return f"http://localhost:{values['HARNESS_PORT']}"


def web_url(values: dict[str, str]) -> str:
    """Return the address of the interface."""
    return f"http://localhost:{values['HARNESS_WEB_PORT']}"
