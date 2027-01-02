"""Regression tests for scheduled market-data ingestion and DB connection helper."""
from __future__ import annotations

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.api import market_data, service
from app.application import db
from app.main import app


class _FakeStore:
    pass


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("TEI_MARKET_DATA_SCHEDULER_SECRET", "test-secret")
    monkeypatch.delenv("CRON_SECRET", raising=False)
    monkeypatch.delenv("TEI_DSE_INSTRUMENT_CODES", raising=False)
    monkeypatch.setattr(app.state, "market_data_import_store", _FakeStore(), raising=False)
    return TestClient(app, raise_server_exceptions=False)


def _post(client, headers=None, **params):
    return client.post(
        "/api/v1/market-data/ingestion/scheduled", params=params, headers=headers or {}
    )


def test_scheduled_requires_credential(client):
    assert _post(client, instrument_code="CRDB").status_code == 401
    assert _post(client, {"authorization": "Bearer wrong"}, instrument_code="CRDB").status_code == 401


def test_scheduled_non_ascii_credential_is_401_not_500(client):
    response = client.post(
        "/api/v1/market-data/ingestion/scheduled",
        params={"instrument_code": "CRDB"},
        headers={"authorization": "Bearer caf\u00e9".encode("utf-8")},
    )
    assert response.status_code == 401


def test_scheduled_valid_credential_runs_ingestion(client, monkeypatch):
    calls = []

    def fake_run(store, code, start, end, mode):
        calls.append((code, start, end, mode))
        return {"instrument": code}

    monkeypatch.setattr(market_data, "_run_live_ingestion", fake_run)
    response = _post(
        client,
        {"authorization": "Bearer test-secret"},
        instrument_codes="crdb, nmb, CRDB",
        start_date="2026-12-01",
        end_date="2026-12-02",
    )
    assert response.status_code == 202, response.text
    assert response.json()["count"] == 2  # de-duplicated
    assert response.json()["failures"] == []
    assert calls[0] == ("CRDB", date(2026, 12, 1), date(2026, 12, 2), "scheduled")


def test_scheduled_continues_after_an_instrument_failure(client, monkeypatch):
    def fake_run(store, code, start, end, mode):
        if code == "NMB":
            raise ValueError("provider rejected input")
        return {"instrument": code}

    monkeypatch.setattr(market_data, "_run_live_ingestion", fake_run)
    response = _post(
        client,
        {"authorization": "Bearer test-secret"},
        instrument_codes="CRDB,NMB,TBL",
        start_date="2026-12-01",
        end_date="2026-12-02",
    )

    assert response.status_code == 202
    assert response.json()["count"] == 2
    assert [run["instrument"] for run in response.json()["runs"]] == ["CRDB", "TBL"]
    assert response.json()["failures"] == [
        {"instrument_code": "NMB", "error_type": "ValueError"}
    ]


def test_scheduled_returns_503_with_failures_when_every_instrument_fails(client, monkeypatch):
    def fail_run(store, code, start, end, mode):
        raise RuntimeError("private provider detail")

    monkeypatch.setattr(market_data, "_run_live_ingestion", fail_run)
    response = _post(
        client,
        {"authorization": "Bearer test-secret"},
        instrument_codes="CRDB,NMB",
        start_date="2026-12-01",
        end_date="2026-12-02",
    )

    assert response.status_code == 503
    assert response.json()["detail"] == {
        "message": "Scheduled ingestion failed.",
        "failures": [
            {"instrument_code": "CRDB", "error_type": "RuntimeError"},
            {"instrument_code": "NMB", "error_type": "RuntimeError"},
        ],
    }
    assert "private provider detail" not in response.text


def test_scheduled_defaults_to_previous_day_window(client, monkeypatch):
    calls = []
    monkeypatch.setattr(
        market_data, "_run_live_ingestion",
        lambda store, code, start, end, mode: calls.append((start, end)) or {},
    )
    response = _post(client, {"authorization": "Bearer test-secret"}, instrument_code="TBL")
    assert response.status_code == 202, response.text
    start, end = calls[0]
    assert (end - start).days == 1


def test_scheduled_rejects_reversed_dates_and_missing_codes(client, monkeypatch):
    monkeypatch.setenv("TEI_DSE_API_BASE_URL", "https://feed.example")
    monkeypatch.setenv("TEI_DSE_API_KEY", "test")
    h = {"authorization": "Bearer test-secret"}
    assert _post(client, h, instrument_code="CRDB",
                 start_date="2026-12-05", end_date="2026-12-01").status_code == 422
    assert _post(client, h).status_code == 422


def test_evening_run_stores_the_engine_day_until_the_dse_feed_is_connected(client, monkeypatch):
    h = {"authorization": "Bearer test-secret"}
    monkeypatch.setattr(market_data, "deliver", lambda store: {"days_added": 1})
    assert _post(client).status_code == 401
    assert _post(client, h).json() == {"days_added": 1}

    def broken(store):
        raise RuntimeError("password=secret")

    monkeypatch.setattr(market_data, "deliver", broken)
    response = _post(client, h)
    assert response.status_code == 503 and "secret" not in response.text
    monkeypatch.setenv("TEI_DSE_API_BASE_URL", "https://feed.example")
    monkeypatch.setenv("TEI_DSE_API_KEY", "test")
    assert _post(client, h).status_code == 422  # now it wants the instruments to fetch


def test_service_delivery_needs_the_shared_secret_and_stops_for_the_dse_feed(client, monkeypatch):
    path, key = "/api/v1/service/market-engine/deliver", {"x-tei-api-key": "test-service-secret"}
    calls = []
    monkeypatch.setattr(service, "deliver", lambda store: calls.append(1) or {"days_added": 1, "latest": "2026-12-31", "rows": {}})
    assert client.post(path).status_code in {401, 403}
    assert client.post(path, headers=key).json() == {"days_added": 1, "latest": "2026-12-31"}
    monkeypatch.setenv("TEI_DSE_API_BASE_URL", "https://feed.example")
    monkeypatch.setenv("TEI_DSE_API_KEY", "test")
    assert client.post(path, headers=key).json()["days_added"] == 0
    assert len(calls) == 1


def test_connect_database_applies_default_timeout(monkeypatch):
    seen = {}
    monkeypatch.setattr(db.psycopg, "connect", lambda url, **kw: seen.update(kw) or object())
    monkeypatch.delenv("TEI_DB_CONNECT_TIMEOUT_SECONDS", raising=False)
    db.connect_database("postgresql://x")
    assert seen["connect_timeout"] == 10
    monkeypatch.setenv("TEI_DB_CONNECT_TIMEOUT_SECONDS", "3")
    db.connect_database("postgresql://x")
    assert seen["connect_timeout"] == 3
    monkeypatch.setenv("TEI_DB_CONNECT_TIMEOUT_SECONDS", "junk")
    db.connect_database("postgresql://x")
    assert seen["connect_timeout"] == 10
    db.connect_database("postgresql://x", connect_timeout=5)
    assert seen["connect_timeout"] == 5
