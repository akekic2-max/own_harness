"""The company's documents: every change also renews what is read from them.

The brand profile comes from the documents. Whoever adds or removes one here does not have to
remember that.
"""

from collections.abc import Callable
from pathlib import Path

from harness_api.brand import BrandProfileBuilder, refresh_brand_profile
from harness_api.knowledge import add_document, delete_document

# Nimmt eine Arbeit an, die nach der Antwort an den Browser läuft.
RunLater = Callable[[Callable[[], object]], None]


class SharedDocuments:
    """Adds and removes documents that all bots read."""

    def __init__(self, data_dir: Path, brand_builder: BrandProfileBuilder) -> None:
        """Use the documents in this data folder."""
        self.data_dir = data_dir
        self.brand_builder = brand_builder

    # Das Auslesen dauert, deshalb wartet niemand darauf.
    def add(self, name: str, data: bytes, later: RunLater) -> dict[str, object]:
        """Save a document and its text, or raise KnowledgeError."""
        entry = add_document(self.data_dir, name, data)
        later(self._refresh_brand)
        return entry

    # Ohne neues Auslesen stünde im Markenprofil noch, was im gelöschten Dokument stand.
    def remove(self, doc_id: str, later: RunLater) -> bool:
        """Delete a document; return False when there is none with this id."""
        if not delete_document(self.data_dir, doc_id):
            return False
        later(self._refresh_brand)
        return True

    def _refresh_brand(self) -> None:
        refresh_brand_profile(self.data_dir, self.brand_builder)
