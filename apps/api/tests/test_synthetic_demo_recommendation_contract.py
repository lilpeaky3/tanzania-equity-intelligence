"""Contract: what the web Recommendation Center posts for a synthetic simulation is accepted.

The fixture holds the exact request bodies the web app builds (handoff -> form draft ->
request) for three TEI_SYNTHETIC_DEMO instruments. A Vitest test asserts the web code
still produces them, so a change to field names, number formats or timestamps on either
side fails CI instead of failing for users.
"""
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app, headers={"x-tei-api-key": "test-service-secret"})
FIXTURE = Path(__file__).parent / "fixtures" / "synthetic_demo_recommendation_requests.json"
REQUESTS = json.loads(FIXTURE.read_text())

SOURCE_FIELDS = (
    "valuation_source_reference",
    "valuation_price_source_reference",
    "financial_quality_source_reference",
    "dividends_source_reference",
    "market_trend_source_reference",
    "liquidity_source_reference",
)


def test_fixture_covers_three_distinct_instruments():
    assert [item["issuer_code"] for item in REQUESTS] == ["NMB-SIM", "EABL-SIM", "YETU-SIM"]


@pytest.mark.parametrize("request_body", REQUESTS, ids=lambda item: item["issuer_code"])
def test_web_simulation_request_is_accepted_and_fully_scored(request_body):
    response = client.post("/api/v1/calculations/recommendation", json=request_body)
    assert response.status_code == 200, response.text
    result = response.json()["result"]

    assert result["issuer_code"] == request_body["issuer_code"]
    assert result["action"] in {"BUY", "HOLD", "SELL"}
    assert result["score"] is not None
    # Every one of the five weighted categories was supplied and scored.
    assert float(result["data_coverage_pct"]) == 100
    assert len(result["categories"]) == 5
    assert all(category["score"] is not None for category in result["categories"])


@pytest.mark.parametrize("request_body", REQUESTS, ids=lambda item: item["issuer_code"])
def test_every_source_reference_identifies_the_data_as_synthetic(request_body):
    for field in SOURCE_FIELDS:
        assert "TEI_SYNTHETIC_DEMO" in request_body[field], field


def test_simulation_requests_use_one_currency_and_a_single_subject():
    for request_body in REQUESTS:
        assert request_body["valuation_currency_code"] == "TZS"
        code = request_body["issuer_code"]
        for field in SOURCE_FIELDS:
            # Any instrument named in a source must be the request's own instrument.
            named = set(re.findall(r"(?:SYNTH\\d{2}|[A-Z0-9]+-SIM(?:-\\d{2})?)", request_body[field]))
            assert named <= {code}, (field, named)
