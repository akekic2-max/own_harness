"""Run the agent only as long as the desktop app lives.

Die Anwendung hält die Eingabe dieses Programms offen. Endet sie, auch durch einen Absturz, schließt
sich die Eingabe und der Agent beendet sich. So bleibt nie ein alter Agent unbemerkt zurück.
"""

import os
import signal
import sys
import threading
import time

from harness_api.main import run

SHUTDOWN_SECONDS = 5


def _stop_with_app() -> None:
    sys.stdin.buffer.read()
    signal.raise_signal(signal.SIGINT)
    # Offene Antworten dürfen das Beenden nicht aufhalten.
    time.sleep(SHUTDOWN_SECONDS)
    os._exit(0)


threading.Thread(target=_stop_with_app, daemon=True).start()
run()
