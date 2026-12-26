"""The Node.js that comes with this package."""

import os
from pathlib import Path

import nodejs_wheel

from harness_device.places import WINDOWS

_ROOT = Path(nodejs_wheel.__file__).parent
_FOLDER = _ROOT if WINDOWS else _ROOT / "bin"
_MODULES = _ROOT if WINDOWS else _ROOT / "lib"

NODE = _FOLDER / ("node.exe" if WINDOWS else "node")
NPM = [str(NODE), str(_MODULES / "node_modules" / "npm" / "bin" / "npm-cli.js")]


# npm-Pakete rufen selbst „node“ auf und müssen genau diese Version finden.
def with_node(env: dict[str, str]) -> dict[str, str]:
    """Put our Node.js first in the search path."""
    return env | {"PATH": f"{_FOLDER}{os.pathsep}{env.get('PATH', '')}"}
