"""Body-size limits applied before a request is parsed, and safe response headers.

Vercel rejects request bodies above 4.5 MB before they reach this service. The evidence
default of 3 MiB is the largest file whose base64 form fits under that. Hosting without the
platform limit can raise TEI_MAX_EVIDENCE_BYTES, up to the 50 MiB the scanner and the private
bucket accept.
"""
from __future__ import annotations

import json
import logging
import os
import re

logger = logging.getLogger(__name__)

DEFAULT_EVIDENCE_BYTES = 3 * 1024 * 1024
LARGEST_EVIDENCE_BYTES = 50 * 1024 * 1024
MAX_CSV_BYTES = 25 * 1024 * 1024
MAX_JSON_BYTES = 2 * 1024 * 1024
_FORM_FIELDS_BYTES = 64 * 1024

_EVIDENCE = re.compile(r"^/api/v1/issuer-reports/[^/]+/evidence(/upload)?/?$")
_CSV_IMPORT = re.compile(r"^/api/v1/market-data/imports/csv/?$")
_DOCS = ("/docs", "/openapi.json")


def max_evidence_bytes() -> int:
    raw = os.getenv("TEI_MAX_EVIDENCE_BYTES", "").strip()
    if not raw:
        return DEFAULT_EVIDENCE_BYTES
    if not raw.isdecimal() or int(raw) == 0:
        logger.error("TEI_MAX_EVIDENCE_BYTES is not a positive whole number. Using the default.")
        return DEFAULT_EVIDENCE_BYTES
    return min(int(raw), LARGEST_EVIDENCE_BYTES)


def max_base64_length(byte_count: int) -> int:
    return 4 * ((byte_count + 2) // 3)


def body_limit(path: str) -> int:
    if _EVIDENCE.match(path):
        return max_base64_length(max_evidence_bytes()) + _FORM_FIELDS_BYTES
    return MAX_CSV_BYTES if _CSV_IMPORT.match(path) else MAX_JSON_BYTES


class RequestLimitsMiddleware:
    """Refuses an oversized body by its declared length, or as soon as the stream passes the limit."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope["path"]
        limit = body_limit(path)
        headers = dict(scope["headers"])
        received, too_large, started = 0, False, False

        async def safe_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                present = {name.lower() for name, _ in message.get("headers", [])}
                extra = [(b"x-content-type-options", b"nosniff"), (b"referrer-policy", b"no-referrer"),
                         (b"x-frame-options", b"DENY"), (b"cache-control", b"no-store")]
                if not path.startswith(_DOCS):
                    extra.append((b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'"))
                message = {**message, "headers": [*message.get("headers", []),
                                                  *(h for h in extra if h[0] not in present)]}
            await send(message)

        async def refuse():
            body = json.dumps({"detail": "The request is too large."}).encode()
            await safe_send({"type": "http.response.start", "status": 413, "headers": [
                (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
                (b"connection", b"close")]})
            await send({"type": "http.response.body", "body": body})

        declared = headers.get(b"content-length", b"")
        if declared.isdigit() and int(declared) > limit:
            await refuse()
            return

        async def counted_receive():
            nonlocal received, too_large
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > limit:
                    too_large = True
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message):
            # Once the limit is passed, only the 413 below may answer.
            if not too_large or started:
                await safe_send(message)

        try:
            await self.app(scope, counted_receive, guarded_send)
        except Exception:
            if not too_large:
                raise
        if too_large and not started:
            await refuse()
