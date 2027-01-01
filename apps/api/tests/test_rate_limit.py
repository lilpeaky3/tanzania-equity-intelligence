"""Request limits: shared in PostgreSQL, and still enforced when the database cannot answer."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient
import psycopg
import pytest

from app.application import rate_limit
from app.application.rate_limit import LIMITS, RateLimiter
from app.main import app

SECRET = {"x-tei-api-key": "test-service-secret"}
CLIENT = "a" * 64
CAPM = {"risk_free_rate": "0.1", "beta": "1", "equity_risk_premium": "0.05"}


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def small_limits(monkeypatch):
    monkeypatch.setitem(LIMITS, "login-account", (2, 60))
    monkeypatch.setitem(LIMITS, "calculation-address", (2, 60))


@pytest.fixture
def client(small_limits, monkeypatch):
    monkeypatch.setattr(app.state, "rate_limiter", RateLimiter(""))
    return TestClient(app)


def test_counts_each_person_and_each_limit_apart_and_starts_again_after_the_window(small_limits):
    clock = Clock()
    limiter = RateLimiter("", clock=clock)
    assert [limiter.take("login-account", "one") for _ in range(3)] == [0, 0, 60]
    assert limiter.take("login-account", "two") == 0
    assert limiter.take("calculation-address", "one") == 0
    clock.now += 59.5
    assert limiter.take("login-account", "one") == 1
    clock.now += 1
    assert limiter.take("login-account", "one") == 0


def test_a_database_fault_keeps_a_limit_and_is_not_retried_on_every_request(small_limits, monkeypatch, caplog):
    clock, calls = Clock(), []

    def unreachable(url, **options):
        calls.append(options)
        raise psycopg.OperationalError("connection to postgresql://tei:hunter2@db failed")

    monkeypatch.setattr(rate_limit, "connect_database", unreachable)
    limiter = RateLimiter("postgresql://db", clock=clock)
    assert [limiter.take("login-account", "one") for _ in range(3)] == [0, 0, 60]
    assert len(calls) == 1 and calls[0]["connect_timeout"] == 2
    assert "hunter2" not in caplog.text and "Shared rate limit unavailable" in caplog.text
    clock.now += 31
    limiter.take("login-account", "one")
    assert len(calls) == 2


def test_calculations_are_limited_per_visitor(client):
    call = lambda headers: client.post("/api/v1/calculations/capm", json=CAPM, headers=headers)
    visitor = {**SECRET, "x-tei-client": CLIENT}
    assert [call(visitor).status_code for _ in range(3)] == [200, 200, 429]
    refused = call(visitor)
    assert 0 < int(refused.headers["retry-after"]) <= 60
    assert call({**SECRET, "x-tei-client": "b" * 64}).status_code == 200
    # An older web deployment sends no visitor. It keeps working.
    assert call(SECRET).status_code == 200


def test_the_service_endpoint_needs_the_service_credential_and_known_limits(client):
    path = "/api/v1/service/rate-limit"
    body = {"checks": [{"limit": "login-account", "client": CLIENT}]}
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, json=body, headers={"x-tei-api-key": "wrong"}).status_code == 401
    assert [client.post(path, json=body, headers=SECRET).json()["retry_after"] for _ in range(3)] == [0, 0, 60]
    for bad in ({"limit": "evidence-upload-user", "client": CLIENT}, {"limit": "login-account", "client": "me@x.tz"}):
        assert client.post(path, json={"checks": [bad]}, headers=SECRET).status_code == 422


def test_two_instances_share_one_count_in_postgresql(small_limits):
    url = os.getenv("TEI_DATABASE_URL")
    if not url:
        pytest.skip("TEI_DATABASE_URL is not configured; requires isolated PostgreSQL.")
    migration = Path(__file__).parents[3] / "supabase/migrations/20270101090000_tei_rate_limits.sql"
    with psycopg.connect(url) as conn:
        conn.execute(migration.read_text("utf-8"))
        conn.execute(migration.read_text("utf-8"))  # Safe to run twice.
    person, first, second = str(uuid4()), RateLimiter(url), RateLimiter(url)
    assert first.take("login-account", person) == 0
    assert second.take("login-account", person) == 0
    assert 0 < first.take("login-account", person) <= 60
    assert not first._local and not second._local

    with psycopg.connect(url, autocommit=True) as conn:
        buckets = [row[0] for row in conn.execute("select bucket from public.tei_rate_limits")]
        assert buckets and not any(person in bucket for bucket in buckets)
        # A connection that died while the instance was paused is replaced.
        conn.execute("select pg_terminate_backend(%s)", (first._connection.info.backend_pid,))
        conn.execute("update public.tei_rate_limits set window_started_at = now() - interval '61 seconds'")
        assert first.take("login-account", person) == 0
        assert not first._local
        for role in ("anon", "authenticated"):
            assert not conn.execute(
                "select has_table_privilege(%s, 'public.tei_rate_limits', 'select,insert,update,delete')", (role,)
            ).fetchone()[0]

    together = str(uuid4())
    limiters = [RateLimiter(url) for _ in range(5)]
    with ThreadPoolExecutor(5) as pool:
        waits = list(pool.map(lambda limiter: limiter.take("login-account", together), limiters))
    assert waits.count(0) == 2
