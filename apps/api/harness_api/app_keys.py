"""Check an app's API key before it is saved."""

from harness_api.app_calls import call_app
from harness_api.tools import CatalogApp, server_config


# fal.ai lässt beim Verbinden jeden Schlüssel zu, auch einen falschen. Erst die Abfrage des Kontos
# sagt mit „credential_rejected“, ob er gilt.
async def accepts_key(app: CatalogApp, key: str) -> bool:
    """Ask the app's `key_check` tool whether it accepts this key.

    Raises:
        Exception: The app cannot be reached or gives no usable answer.

    """
    config = server_config({"url": app.url, "token": key})
    answer = await call_app(config, app.key_check, {})
    if "status" not in answer:
        msg = f"{app.name} could not check the key"
        raise RuntimeError(msg)
    return answer.get("credential_rejected") is not True
