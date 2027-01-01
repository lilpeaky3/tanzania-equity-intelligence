"""Request limits counted in PostgreSQL, so every serverless instance shares them.

If the database cannot answer, requests are counted in this process instead. That is weaker,
because each instance counts alone, but a database fault neither removes the limit nor takes
down sign-in and the calculators. The shared counter is tried again after a short pause.
"""
from __future__ import annotations

from collections.abc import Callable
import hashlib
import logging
import math
import os
import random
import threading
import time

import psycopg

from app.application.db import connect_database

logger = logging.getLogger(__name__)

# name: (requests, seconds). Many students can share one campus address, so limits that
# only see an address are generous. Limits on one account or one person are tighter.
LIMITS: dict[str, tuple[int, int]] = {
    "login-address": (100, 600),
    "login-account": (10, 900),
    "register-address": (60, 3600),
    "recover-address": (60, 3600),
    "recover-account": (5, 3600),
    "reset-address": (60, 3600),
    "calculation-address": (240, 60),
    "calculation-save-user": (60, 600),
    "evidence-upload-user": (30, 3600),
    "market-import-user": (30, 3600),
}

_RETRY_SHARED_AFTER_SECONDS = 30
_MAX_LOCAL_BUCKETS = 10_000

_TAKE = """
insert into public.tei_rate_limits as r (bucket) values (%(bucket)s)
on conflict (bucket) do update set
  hits = case when r.window_started_at <= now() - make_interval(secs => %(window)s)
              then 1 else least(r.hits, 1000000) + 1 end,
  window_started_at = case when r.window_started_at <= now() - make_interval(secs => %(window)s)
              then now() else r.window_started_at end
returning hits, extract(epoch from window_started_at + make_interval(secs => %(window)s) - now())::float8
"""


class RateLimiter:
    def __init__(
        self, database_url: str | None = None, *, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._url = os.getenv("TEI_DATABASE_URL", "") if database_url is None else database_url
        self._clock = clock
        self._lock = threading.Lock()
        self._connection: psycopg.Connection | None = None
        self._shared_again_at = 0.0
        self._local: dict[str, tuple[float, int]] = {}

    def take(self, limit: str, identity: str) -> int:
        """Count one request. Returns 0 if it is allowed, or the seconds to wait."""
        allowed, window = LIMITS[limit]
        bucket = hashlib.sha256(f"{limit}:{identity}".encode()).hexdigest()
        with self._lock:
            counted = self._take_shared(bucket, window) or self._take_local(bucket, window)
        hits, seconds_left = counted
        return max(1, math.ceil(seconds_left)) if hits > allowed else 0

    def _take_shared(self, bucket: str, window: int) -> tuple[int, float] | None:
        if not self._url or self._clock() < self._shared_again_at:
            return None
        # A paused serverless instance can wake with a dead connection, so try a fresh one once.
        attempts = 2 if self._connection is not None else 1
        for attempt in range(attempts):
            try:
                if self._connection is None:
                    self._connection = connect_database(
                        self._url, autocommit=True, prepare_threshold=None,
                        connect_timeout=2, tcp_user_timeout=2000,
                    )
                row = self._connection.execute(_TAKE, {"bucket": bucket, "window": window}).fetchone()
                if random.random() < 0.01:
                    self._connection.execute(
                        "delete from public.tei_rate_limits where window_started_at < now() - interval '1 day'"
                    )
                return row[0], row[1]
            except psycopg.Error as error:
                self._close()
                if attempt == attempts - 1:
                    self._shared_again_at = self._clock() + _RETRY_SHARED_AFTER_SECONDS
                    logger.error(
                        "Shared rate limit unavailable, counting in this instance only "
                        "(error_type=%s, sqlstate=%s)", type(error).__name__, error.sqlstate,
                    )
        return None

    def _take_local(self, bucket: str, window: int) -> tuple[int, float]:
        now = self._clock()
        if len(self._local) >= _MAX_LOCAL_BUCKETS:
            self._local = {k: v for k, v in self._local.items() if v[0] > now}
            if len(self._local) >= _MAX_LOCAL_BUCKETS:
                self._local.clear()
        ends_at, hits = self._local.get(bucket, (0.0, 0))
        if ends_at <= now:
            ends_at, hits = now + window, 0
        self._local[bucket] = (ends_at, hits + 1)
        return hits + 1, ends_at - now

    def _close(self) -> None:
        connection, self._connection = self._connection, None
        if connection is not None:
            try:
                connection.close()
            except psycopg.Error:
                pass
