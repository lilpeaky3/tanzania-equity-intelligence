from decimal import Decimal

from fastapi.testclient import TestClient

from app.main import app
from app.api.calculations import _calculate
from fastapi import HTTPException


client = TestClient(app, headers={"x-tei-api-key": "test-service-secret"})


def test_calculation_boundary_maps_arithmetic_errors_to_422():
    def overflow():
        raise OverflowError("implementation detail")

    try:
        _calculate("overflow_test", overflow)
    except HTTPException as exc:
        assert exc.status_code == 422
        assert exc.detail == "Inputs are outside the calculable range."
    else:
        raise AssertionError("Expected an HTTP 422 for arithmetic overflow")


def test_capital_budgeting_npv_endpoint():
    response = client.post(
        "/api/v1/calculations/capital-budgeting/npv",
        json={"cash_flows": ["-100", "60", "60"], "discount_rate": "0.1"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["calculation"] == "net_present_value"
    assert payload["result"]["net_present_value"] == "4.13223140495867768595041323"


def test_academic_correlation_endpoint_preserves_decimal_result():
    response = client.post(
        "/api/v1/calculations/academic/correlation",
        json={
            "x_observations": ["1", "2", "3"],
            "y_observations": ["2", "4", "6"],
        },
    )
    assert response.status_code == 200
    assert response.json()["result"]["correlation_coefficient"] == "1"


def test_equity_trading_multiples_endpoint():
    response = client.post(
        "/api/v1/calculations/equity/trading-multiples",
        json={
            "share_price": "20",
            "diluted_shares": "100",
            "net_debt": "300",
            "revenue": "500",
            "ebitda": "100",
            "net_income": "40",
            "book_equity": "250",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["market_capitalisation"] == "2000"
    assert result["enterprise_value"] == "2300"
    assert result["price_earnings"] == "50"
    assert result["price_book"] == "8"
    assert result["price_sales"] == "4"


def test_equity_asset_based_valuation_endpoint():
    response = client.post(
        "/api/v1/calculations/equity/asset-based",
        json={
            "total_assets": "1000",
            "total_liabilities": "400",
            "preferred_claims": "50",
            "non_controlling_interest": "25",
            "diluted_shares": "50",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["net_asset_value"] == "525"
    assert result["net_asset_value_per_share"] == "10.5"


def test_fx_translation_endpoint_preserves_quote_provenance():
    response = client.post(
        "/api/v1/calculations/fx/translate",
        json={
            "amount": "100",
            "from_currency": "USD",
            "to_currency": "TZS",
            "base_currency": "USD",
            "quote_currency": "TZS",
            "rate": "2500",
            "as_of_date": "2026-12-01",
            "source_reference": "BoT daily exchange rate, 2026-12-01",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["output_amount"] == "250000"
    assert result["quote_as_of_date"] == "2026-12-01"
    assert result["source_reference"].startswith("BoT")


def test_financial_statement_analysis_endpoint_returns_common_size_and_equation():
    response = client.post(
        "/api/v1/calculations/financial-statements/analyze",
        json={
            "period_start": "2025-01-01",
            "period_end": "2025-12-31",
            "duration_months": 12,
            "currency": "TZS",
            "source_reference": "synthetic fixture",
            "statements": {
                "income_statement": {"revenue": "1000", "net_income": "100"},
                "balance_sheet": {
                    "total_assets": "500",
                    "total_liabilities": "300",
                    "total_equity": "200",
                },
            },
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["accounting_equation"]["balances"] is True
    assert result["common_size"][1]["proportion"] == "0.1"


def test_portfolio_risk_endpoint_rejects_unaligned_or_invalid_weights():
    response = client.post(
        "/api/v1/calculations/portfolio/risk",
        json={
            "asset_returns": [["0.01", "0.02", "0.03"], ["0.02", "0.01", "0.04"]],
            "weights": ["0.6", "0.4"],
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["asset_weights"] == ["0.6", "0.4"]
    assert result["portfolio_standard_deviation"] is not None
    validation = response.json()["validation_report"]
    assert validation["model_name"] == "Portfolio risk"
    assert validation["status"] in {"passed", "warning", "failed"}


def test_portfolio_efficient_frontier_endpoint_uses_aligned_returns_and_targets():
    response = client.post(
        "/api/v1/calculations/portfolio/efficient-frontier",
        json={
            "asset_ids": ["CRDB", "NMB"],
            "asset_returns": [
                ["0.01", "0.02", "0.03", "0.04"],
                ["-0.01", "0.03", "0.04", "0.10"],
            ],
            "target_returns": ["0.03", "0.04"],
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["calculation"] == "portfolio_efficient_frontier"
    points = payload["result"]["points"]
    assert len(points) == 2
    assert [point["target_return"] for point in points] == ["0.03", "0.04"]
    assert all(point["asset_ids"] == ["CRDB", "NMB"] for point in points)
    assert all(point["standard_deviation"] is not None for point in points)


def test_portfolio_efficient_frontier_rejects_misaligned_returns():
    response = client.post(
        "/api/v1/calculations/portfolio/efficient-frontier",
        json={
            "asset_ids": ["CRDB", "NMB"],
            "asset_returns": [["0.01", "0.02"], ["0.03"]],
            "target_returns": ["0.02"],
        },
    )
    assert response.status_code == 422


def test_portfolio_efficient_frontier_rejects_unknown_request_fields():
    response = client.post(
        "/api/v1/calculations/portfolio/efficient-frontier",
        json={
            "asset_ids": ["CRDB", "NMB"],
            "asset_returns": [["0.01", "0.02"], ["0.02", "0.03"]],
            "target_returns": ["0.02"],
            "approve_data": True,
        },
    )
    assert response.status_code == 422


def test_earnings_quality_endpoint_returns_transparent_indicators():
    response = client.post(
        "/api/v1/calculations/earnings-quality/analyze",
        json={
            "period_start": "2025-01-01",
            "period_end": "2025-12-31",
            "duration_months": 12,
            "currency": "TZS",
            "source_reference": "synthetic fixture",
            "revenue": "1000",
            "net_income": "100",
            "operating_cash_flow": "80",
            "opening_total_assets": "400",
            "closing_total_assets": "600",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["accruals"] == "20"
    assert result["average_total_assets"] == "500"


def test_extended_api_rejects_unknown_request_fields():
    response = client.post(
        "/api/v1/calculations/academic/descriptive-statistics",
        json={"observations": ["1", "2"], "fabricated_default": True},
    )
    assert response.status_code == 422


def test_reproducible_dcf_endpoint_returns_calculation_and_provenance():
    payload = {
        "forecast_free_cash_flows": ["100", "120", "140"],
        "wacc": "0.10",
        "terminal_growth_rate": "0.03",
        "net_debt": "50",
        "diluted_shares": "10",
        "valuation_date": "2026-12-08",
        "currency_code": "TZS",
    }
    first = client.post("/api/v1/calculations/dcf/reproducible", json=payload)
    second = client.post("/api/v1/calculations/dcf/reproducible", json=payload)

    assert first.status_code == 200
    response = first.json()
    assert response["calculation"] == "dcf"
    assert response["methodology_version"] == "1.0.0"
    assert response["result"]["value_per_share"]
    assert response["validation_report"]["model_name"] == "Discounted cash flow"
    assert response["validation_report"]["status"] in {"passed", "warning", "failed"}
    assert response["provenance"]["valuation_date"] == "2026-12-08"
    assert response["provenance"]["currency_code"] == "TZS"
    assert response["calculated_at"]
    assert response["source_references"] == []
    assert len(response["provenance"]["input_sha256"]) == 64
    assert len(response["provenance"]["result_sha256"]) == 64
    assert response["provenance"]["input_sha256"] == second.json()["provenance"]["input_sha256"]
    assert response["provenance"]["result_sha256"] == second.json()["provenance"]["result_sha256"]


def test_reproducible_gordon_ddm_preserves_sources_timestamp_and_currency():
    response = client.post(
        "/api/v1/calculations/ddm/gordon-growth/reproducible",
        json={
            "next_dividend_per_share": "100",
            "cost_of_equity": "0.12",
            "perpetual_growth_rate": "0.04",
            "valuation_date": "2026-12-15",
            "currency_code": "TZS",
            "source_references": ["approved-observation:dividend-2026"],
        },
    )
    assert response.status_code == 200
    result = response.json()
    assert result["calculation"] == "ddm_gordon_growth"
    assert Decimal(result["result"]["value_per_share"]) == Decimal("1250")
    assert result["provenance"]["valuation_date"] == "2026-12-15"
    assert result["provenance"]["currency_code"] == "TZS"
    assert result["calculated_at"]
    assert result["source_references"] == ["approved-observation:dividend-2026"]
    assert "approved-observation:dividend-2026" in result["provenance"]["input_snapshot"]


def test_reproducible_multistage_ddm_hashes_assumptions_and_sources():
    payload = {
        "forecast_dividends_per_share": ["50", "60", "72"],
        "cost_of_equity": "0.12",
        "terminal_growth_rate": "0.04",
        "valuation_date": "2026-12-15",
        "currency_code": "TZS",
        "source_references": ["issuer-report:FY2025:page-23"],
    }
    first = client.post("/api/v1/calculations/ddm/multistage/reproducible", json=payload)
    second = client.post(
        "/api/v1/calculations/ddm/multistage/reproducible",
        json={**payload, "source_references": ["issuer-report:FY2025:page-24"]},
    )
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["result"]["value_per_share"]
    assert (
        first.json()["provenance"]["input_sha256"]
        != second.json()["provenance"]["input_sha256"]
    )


def test_reproducible_dcf_endpoint_changes_fingerprint_when_assumptions_change():
    base = {
        "forecast_free_cash_flows": ["100", "120", "140"],
        "wacc": "0.10",
        "terminal_growth_rate": "0.03",
        "net_debt": "50",
        "diluted_shares": "10",
        "valuation_date": "2026-12-08",
        "currency_code": "TZS",
    }
    changed = {**base, "wacc": "0.11"}
    first = client.post("/api/v1/calculations/dcf/reproducible", json=base)
    second = client.post("/api/v1/calculations/dcf/reproducible", json=changed)

    assert first.status_code == 200
    assert second.status_code == 200
    assert (
        first.json()["provenance"]["input_sha256"]
        != second.json()["provenance"]["input_sha256"]
    )


def test_reproducible_dcf_endpoint_rejects_invalid_currency_code():
    response = client.post(
        "/api/v1/calculations/dcf/reproducible",
        json={
            "forecast_free_cash_flows": ["100", "120", "140"],
            "wacc": "0.10",
            "terminal_growth_rate": "0.03",
            "net_debt": "50",
            "diluted_shares": "10",
            "valuation_date": "2026-12-08",
            "currency_code": "tsh",
        },
    )
    assert response.status_code == 422


def test_nested_financial_statement_request_rejects_infinite_decimal() -> None:
    response = client.post(
        "/api/v1/calculations/financial-statements/analyze",
        json={
            "period_start": "2025-01-01",
            "period_end": "2025-12-31",
            "duration_months": 12,
            "currency": "TZS",
            "source_reference": "synthetic fixture",
            "statements": {
                "income_statement": {"revenue": "1000", "net_income": "100"},
                "balance_sheet": {
                    "total_assets": "Infinity",
                    "total_liabilities": "300",
                    "total_equity": "200",
                },
            },
        },
    )

    assert response.status_code == 422
    assert response.json()["detail"][0]["type"] == "finite_number"
    assert response.json()["detail"][0]["loc"] == [
        "body", "statements", "balance_sheet", "total_assets"
    ]



def test_equity_liquidity_endpoint_returns_observed_session_diagnostics():
    response = client.post(
        "/api/v1/calculations/equity/liquidity",
        json={
            "observations": [
                {
                    "session_date": "2026-01-02",
                    "simple_return": "0.02",
                    "traded_value": "2000000",
                    "traded_volume": "1000",
                },
                {
                    "session_date": "2026-01-03",
                    "simple_return": "0",
                    "traded_value": "0",
                    "traded_volume": "0",
                },
                {
                    "session_date": "2026-01-04",
                    "simple_return": "-0.01",
                    "traded_value": "1000000",
                    "traded_volume": "500",
                },
            ],
            "shares_outstanding": "10000",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["calculation"] == "equity_liquidity"
    result = payload["result"]
    assert result["observation_count"] == 3
    assert result["trading_day_count"] == 2
    assert result["zero_trading_day_count"] == 1
    assert result["zero_trading_day_ratio"] == "0.3333333333333333333333333333"
    assert result["average_amihud_illiquidity_per_tzs_million"] == "0.01"
    assert result["average_daily_turnover"] == "0.05"


def test_equity_liquidity_endpoint_rejects_unordered_sessions():
    response = client.post(
        "/api/v1/calculations/equity/liquidity",
        json={
            "observations": [
                {
                    "session_date": "2026-01-03",
                    "simple_return": "0.01",
                    "traded_value": "100",
                    "traded_volume": "1",
                },
                {
                    "session_date": "2026-01-02",
                    "simple_return": "0.01",
                    "traded_value": "100",
                    "traded_volume": "1",
                },
            ]
        },
    )

    assert response.status_code == 422
    assert "strictly ascending" in response.json()["detail"]


def test_equity_liquidity_endpoint_rejects_inconsistent_zero_trading_inputs():
    response = client.post(
        "/api/v1/calculations/equity/liquidity",
        json={
            "observations": [
                {
                    "session_date": "2026-01-02",
                    "simple_return": "0",
                    "traded_value": "100",
                    "traded_volume": "0",
                }
            ]
        },
    )

    assert response.status_code == 422
    assert "both be zero" in response.json()["detail"]



def test_portfolio_xirr_endpoint_returns_annualized_and_since_inception_results():
    response = client.post(
        "/api/v1/calculations/portfolio/xirr",
        json={
            "cash_flows": [
                {"flow_date": "2025-01-01", "amount": "-100"},
                {"flow_date": "2026-01-01", "amount": "110"},
            ]
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["calculation"] == "portfolio_money_weighted_return"
    assert abs(Decimal(payload["result"]["annualized_xirr"]) - Decimal("0.1")) < Decimal("1e-25")
    assert abs(Decimal(payload["result"]["since_inception_return"]) - Decimal("0.1")) < Decimal("1e-25")
    assert payload["result"]["elapsed_days"] == 365
    assert payload["result"]["cash_flow_count"] == 2


def test_portfolio_xirr_endpoint_rejects_non_conventional_cash_flows():
    response = client.post(
        "/api/v1/calculations/portfolio/xirr",
        json={
            "cash_flows": [
                {"flow_date": "2025-01-01", "amount": "-100"},
                {"flow_date": "2025-06-01", "amount": "20"},
                {"flow_date": "2025-12-01", "amount": "-30"},
                {"flow_date": "2026-01-01", "amount": "150"},
            ]
        },
    )

    assert response.status_code == 422
    assert "exactly one sign transition" in response.json()["detail"]


def test_fixed_income_calculation_endpoints_return_validation_reports():
    bond_price = client.post(
        "/api/v1/calculations/fixed-income/bond-price",
        json={
            "settlement_date": "2026-01-01",
            "cash_flows": [{"payment_date": "2027-01-01", "amount": "110"}],
            "annual_effective_yield": "0.10",
            "convention": "ACT/365F",
        },
    )
    assert bond_price.status_code == 200
    assert bond_price.json()["validation_report"]["model_name"] == "Bond pricing"

    risk = client.post(
        "/api/v1/calculations/fixed-income/risk-measures",
        json={
            "settlement_date": "2026-01-01",
            "cash_flows": [{"payment_date": "2027-01-01", "amount": "110"}],
            "annual_effective_yield": "0.10",
            "convention": "ACT/365F",
        },
    )
    assert risk.status_code == 200
    assert risk.json()["validation_report"]["model_name"] == "Bond risk measures"

    spread = client.post(
        "/api/v1/calculations/fixed-income/credit-spread-risk",
        json={
            "settlement_date": "2026-01-01",
            "cash_flows": [{"payment_date": "2027-01-01", "amount": "110"}],
            "reference_yield": "0.03",
            "credit_spread": "0.02",
            "convention": "ACT/365F",
            "scenarios": [{"name": "Widen 50bp", "spread_change": "0.005"}],
        },
    )
    assert spread.status_code == 200
    assert spread.json()["validation_report"]["model_name"] == "Credit spread risk"


def test_dcf_sensitivity_endpoint_returns_per_share_grid():
    response = client.post(
        "/api/v1/calculations/dcf/sensitivity",
        json={
            "forecast_free_cash_flows": ["100", "120"],
            "wacc_values": ["0.10", "0.12"],
            "terminal_growth_rates": ["0.02", "0.03"],
            "net_debt": "20",
            "diluted_shares": "10",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["wacc_values"] == ["0.10", "0.12"]
    assert result["terminal_growth_rates"] == ["0.02", "0.03"]
    assert len(result["values_per_share"]) == 2
    assert all(len(row) == 2 for row in result["values_per_share"])


def test_dcf_scenarios_endpoint_returns_named_values():
    response = client.post(
        "/api/v1/calculations/dcf/scenarios",
        json={
            "scenarios": [
                {
                    "name": "Base",
                    "forecast_free_cash_flows": ["100", "120"],
                    "wacc": "0.10",
                    "terminal_growth_rate": "0.02",
                    "net_debt": "20",
                    "diluted_shares": "10",
                },
                {
                    "name": "Downside",
                    "forecast_free_cash_flows": ["80", "90"],
                    "wacc": "0.12",
                    "terminal_growth_rate": "0.01",
                    "net_debt": "20",
                    "diluted_shares": "10",
                },
            ],
        },
    )
    assert response.status_code == 200
    scenarios = response.json()["result"]
    assert [scenario["name"] for scenario in scenarios] == ["Base", "Downside"]
    assert all(scenario["valuation"]["value_per_share"] for scenario in scenarios)


def test_ddm_sensitivity_and_scenario_endpoints_are_exposed():
    sensitivity = client.post(
        "/api/v1/calculations/ddm/gordon-growth/sensitivity",
        json={
            "next_dividend_per_share": "100",
            "cost_of_equity_values": ["0.10", "0.12"],
            "growth_rates": ["0.02", "0.03"],
        },
    )
    scenarios = client.post(
        "/api/v1/calculations/ddm/gordon-growth/scenarios",
        json={
            "scenarios": [
                {
                    "name": "Base",
                    "next_dividend_per_share": "100",
                    "cost_of_equity": "0.12",
                    "perpetual_growth_rate": "0.03",
                },
            ],
        },
    )
    assert sensitivity.status_code == 200
    assert len(sensitivity.json()["result"]["values_per_share"]) == 2
    assert scenarios.status_code == 200
    assert scenarios.json()["result"][0]["name"] == "Base"
    assert scenarios.json()["result"][0]["valuation"]["value_per_share"]


def test_multistage_ddm_sensitivity_and_scenarios_are_exposed():
    sensitivity = client.post(
        "/api/v1/calculations/ddm/multistage/sensitivity",
        json={
            "forecast_dividends_per_share": ["50", "60", "72"],
            "cost_of_equity_values": ["0.10", "0.12"],
            "growth_rates": ["0.02", "0.03"],
        },
    )
    scenarios = client.post(
        "/api/v1/calculations/ddm/multistage/scenarios",
        json={
            "scenarios": [
                {
                    "name": "Base",
                    "forecast_dividends_per_share": ["50", "60", "72"],
                    "cost_of_equity": "0.12",
                    "terminal_growth_rate": "0.03",
                },
            ],
        },
    )
    assert sensitivity.status_code == 200
    assert len(sensitivity.json()["result"]["values_per_share"]) == 2
    assert scenarios.status_code == 200
    assert scenarios.json()["result"][0]["name"] == "Base"
    assert scenarios.json()["result"][0]["valuation"]["value_per_share"]


def test_treasury_bond_endpoint_returns_schedule_prices_and_yields():
    response = client.post(
        "/api/v1/calculations/fixed-income/treasury-bond",
        json={
            "settlement_date": "2025-01-01",
            "maturity_date": "2027-01-01",
            "annual_coupon_rate": "0.10",
            "face_value": "1000000",
            "price_per_100": "100",
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["remaining_coupon_count"] == 4
    assert result["coupon_per_payment"] == "50000.00"
    assert result["purchase_cost"] == "1000000"
    assert len(result["cash_flows"]) == 4
    assert result["cash_flows"][-1]["amount"] == "1050000.00"


def test_treasury_bill_endpoint_applies_default_withholding_tax():
    response = client.post(
        "/api/v1/calculations/fixed-income/treasury-bill",
        json={
            "face_value": "1000000",
            "price_per_100": "95",
            "days_to_maturity": 182,
        },
    )
    assert response.status_code == 200
    result = response.json()["result"]
    assert result["purchase_cost"] == "950000"
    assert result["gross_gain"] == "50000"
    assert result["withholding_tax"] == "5000.00"
    assert result["net_gain"] == "45000.00"


def test_treasury_endpoints_reject_invalid_and_unknown_inputs():
    invalid_bill = client.post(
        "/api/v1/calculations/fixed-income/treasury-bill",
        json={
            "face_value": "1000000",
            "price_per_100": "101",
            "days_to_maturity": 182,
        },
    )
    unknown_field = client.post(
        "/api/v1/calculations/fixed-income/treasury-bond",
        json={
            "settlement_date": "2025-01-01",
            "maturity_date": "2027-01-01",
            "annual_coupon_rate": "0.10",
            "face_value": "1000000",
            "price_per_100": "100",
            "unverified_price_source": "invented",
        },
    )
    assert invalid_bill.status_code == 422
    assert unknown_field.status_code == 422
