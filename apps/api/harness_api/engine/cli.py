"""Helpers shared by the engines that drive an unmodified command-line agent."""

import asyncio
import os
import re
import shutil
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from pathlib import Path

STREAM_LIMIT = 16 * 1024 * 1024
# npm writes `.cmd` wrappers on Windows that call a script under `%dp0%\node_modules`.
_SHIM_TARGET = re.compile(r'"%~?dp0%?\\(node_modules\\[^"]+)"', re.IGNORECASE)


def resolve_command(binary: str) -> list[str] | None:
    """Return the argv prefix that starts `binary`, or None if it is not installed.

    On Windows, npm installs CLIs as `.cmd` wrappers. Running those would pass the user's
    text through `cmd.exe`, so the wrapper is resolved to the script or program behind it.
    """
    path = shutil.which(binary)
    if path is None:
        return None
    if Path(path).suffix.lower() not in (".cmd", ".bat"):
        return [path]
    match = _SHIM_TARGET.search(Path(path).read_text(encoding="utf-8", errors="replace"))
    if match is None:
        return None
    target = Path(path).parent / match.group(1).replace("\\", os.sep)
    if target.suffix.lower() == ".exe":
        return [str(target)]
    node = shutil.which("node")
    return [node, str(target)] if node else None


@dataclass(frozen=True)
class ProcessEnd:
    """Exit code and last stderr line of a finished process."""

    code: int
    detail: str

    def describe(self) -> str:
        """Return a short reason for the error message shown to the person."""
        return self.detail or f"Exit-Code {self.code}"


async def stream_lines(
    argv: Sequence[str], cwd: Path, stdin: str | None = None, env: dict[str, str] | None = None
) -> AsyncIterator[bytes | ProcessEnd]:
    """Run a process and yield its stdout lines, then a `ProcessEnd`.

    The prompt goes through stdin, never through the command line. The process is killed
    when the consumer stops early, for example because the person pressed "Stopp".
    """
    process = await asyncio.create_subprocess_exec(
        *argv,
        cwd=cwd,
        stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        limit=STREAM_LIMIT,
        env={**os.environ, **(env or {})},
    )
    assert process.stdout is not None and process.stderr is not None  # noqa: S101 - PIPE set
    stderr_task = asyncio.create_task(process.stderr.read())
    try:
        if stdin is not None and process.stdin is not None:
            process.stdin.write(stdin.encode("utf-8"))
            await process.stdin.drain()
            process.stdin.close()
        async for line in process.stdout:
            yield line
        await process.wait()
        stderr = (await stderr_task).decode(errors="replace").strip()
        yield ProcessEnd(process.returncode or 0, stderr.splitlines()[-1] if stderr else "")
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
        stderr_task.cancel()


async def run_quick(argv: Sequence[str], timeout: float = 20.0) -> tuple[int, str]:
    """Run a short command and return its exit code and stdout (stderr appended)."""
    try:
        process = await asyncio.create_subprocess_exec(
            *argv,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except OSError:
        return 127, ""
    try:
        out, err = await asyncio.wait_for(process.communicate(), timeout)
    except TimeoutError:
        process.kill()
        await process.wait()
        return 124, ""
    text = out.decode(errors="replace") + err.decode(errors="replace")
    return process.returncode or 0, text
