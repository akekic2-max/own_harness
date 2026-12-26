"""Files the browser sends inside JSON."""

import base64
import binascii

from fastapi import HTTPException


def decode_upload(data: str) -> bytes:
    """Return the bytes of a base64-encoded file, or raise 422."""
    try:
        return base64.b64decode(data, validate=True)
    except binascii.Error as error:
        raise HTTPException(422, "Datei konnte nicht gelesen werden") from error
