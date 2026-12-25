from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app, headers={"x-tei-api-key": "test-service-secret"})


def payload():
    return {
        "issuer_code": "TBL",
        "company_name": "TBL",
        "as_of": "2026-12-15T12:00:00Z",
        "valuation_fair_value_per_share": "120",
        "valuation_current_share_price": "100",
        "valuation_currency_code": "TZS",
        "valuation_observed_at": "2026-12-14T12:00:00Z",
        "valuation_source_reference": "DCF calculation 17",
        "valuation_price_observed_at": "2026-12-15T10:00:00Z",
        "valuation_price_source_reference": "DSE observed close",
        "return_on_equity_pct": "12",
        "debt_to_equity": "0.8",
        "financial_quality_observed_at": "2026-12-14T12:00:00Z",
        "financial_quality_source_reference": "Approved issuer financials",
        "dividend_yield_pct": "3",
        "dividends_observed_at": "2026-12-10T12:00:00Z",
        "dividends_source_reference": "Approved dividend record",
        "price_trend_pct": "7",
        "market_trend_observed_at": "2026-12-14T12:00:00Z",
        "market_trend_source_reference": "Dated DSE bar calculation",
        "zero_trading_day_ratio": "0.1",
        "amihud_illiquidity_per_tzs_million": "0.05",
        "liquidity_observed_at": "2026-12-14T12:00:00Z",
        "liquidity_source_reference": "TEI equity liquidity result",
    }


def test_recommendation_endpoint_returns_score_methodology_and_metric_lineage():
    response = client.post("/api/v1/calculations/recommendation", json=payload())

    assert response.status_code == 200
    result = response.json()
    assert result["calculation"] == "buy_hold_sell_recommendation"
    assert result["methodology_version"] == "1.1.0"
    assert result["result"]["action"] == "BUY"
    assert result["result"]["score"] == "77.00"
    assert result["result"]["confidence_pct"] == "100.00"
    assert result["result"]["categories"][0]["metrics"][0]["source_reference"] == "DCF calculation 17"
    assert result["result"]["categories"][0]["metrics"][0]["observed_at"] == "2026-12-15T10:00:00+00:00"


def test_recommendation_endpoint_accepts_dcf_output_and_sourced_current_price():
    request = payload()

    response = client.post("/api/v1/calculations/recommendation", json=request)

    assert response.status_code == 200
    valuation = response.json()["result"]["categories"][0]
    assert valuation["score"] == "80.00"
    assert valuation["metrics"][0]["value"] == "20.0"
    assert valuation["metrics"][1]["value"] == "120"
    assert valuation["metrics"][2]["value"] == "100"
    assert valuation["metrics"][2]["source_reference"] == "DSE observed close"


def test_recommendation_endpoint_reports_insufficient_data_without_inventing_a_score():
    response = client.post(
        "/api/v1/calculations/recommendation",
        json={
            "issuer_code": "TBL",
            "company_name": "TBL",
            "as_of": "2026-12-15T12:00:00Z",
        },
    )

    assert response.status_code == 200
    result = response.json()["result"]
    assert result["action"] == "INSUFFICIENT DATA"
    assert result["score"] is None
    assert result["confidence_pct"] == "0.00"


def test_recommendation_endpoint_rejects_untrusted_future_or_extra_inputs():
    future = payload() | {"valuation_observed_at": "2026-12-16T12:00:00Z"}
    response = client.post("/api/v1/calculations/recommendation", json=future)
    assert response.status_code == 422

    unknown = payload() | {"market_price": "100"}
    response = client.post("/api/v1/calculations/recommendation", json=unknown)
    assert response.status_code == 422


def test_recommendation_endpoint_requires_service_authentication():
    unauthenticated = TestClient(app)
    response = unauthenticated.post(
        "/api/v1/calculations/recommendation",
        json=payload(),
    )

    assert response.status_code == 401


def test_recommendation_endpoint_rejects_as_of_more_than_five_minutes_in_future():
    future_as_of = datetime.now(timezone.utc) + timedelta(minutes=6)
    response = client.post(
        "/api/v1/calculations/recommendation",
        json=payload() | {"as_of": future_as_of.isoformat()},
    )
    assert response.status_code == 422
    assert response.json()["detail"] == "as_of cannot be in the future."
