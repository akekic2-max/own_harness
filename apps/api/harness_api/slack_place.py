"""Write into one Slack conversation: texts, approval cards and files."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from slack_sdk.web.async_client import AsyncWebClient


@dataclass(frozen=True)
class Place:
    """The Slack conversation an answer goes to."""

    web: AsyncWebClient
    channel: str
    thread: str

    async def post(self, text: str) -> str:
        """Write a message and return its id."""
        posted = await self.web.chat_postMessage(
            channel=self.channel, thread_ts=self.thread or None, markdown_text=text
        )
        return posted["ts"]

    async def post_card(self, blocks: list[dict[str, Any]], notification: str) -> None:
        """Write a message with buttons."""
        await self.web.chat_postMessage(
            channel=self.channel, thread_ts=self.thread or None, blocks=blocks, text=notification
        )

    async def change(self, message: str, text: str) -> None:
        """Replace a text the bot wrote."""
        await self.web.chat_update(channel=self.channel, ts=message, markdown_text=text)

    # Ohne die leere Liste blieben die Knöpfe stehen.
    async def close_card(self, message: str, result: str) -> None:
        """Replace a card and its buttons with what was decided."""
        await self.web.chat_update(channel=self.channel, ts=message, text=result, blocks=[])

    async def upload(self, file: Path) -> None:
        """Send a picture or video."""
        await self.web.files_upload_v2(
            file=str(file),
            filename=file.name,
            channel=self.channel,
            thread_ts=self.thread or None,
        )
