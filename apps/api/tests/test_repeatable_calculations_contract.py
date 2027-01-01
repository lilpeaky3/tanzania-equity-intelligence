"""The web server repeats saved calculations to confirm them. Its list must fit the real engine."""
import json
from pathlib import Path

from fastapi.testclient import TestClient
import pytest

from app.main import app

METHODS = json.loads(
    (Path(__file__).parents[2] / "web/src/lib/repeatable-calculations.json").read_text("utf-8")
)
CLAIMS = {"net_debt": "50", "diluted_shares": "100", "other_claims": "0", "non_operating_assets": "0"}
CONTEXT = {"valuation_date": "2026-12-31", "currency_code": "TZS", "source_references": ["Synthetic"],
           "issuer_code": "TBL", "security_code": "TBL"}
AXES = {"cost_of_equity_values": ["0.15", "0.16"], "growth_rates": ["0.03", "0.04"]}
GORDON = {"next_dividend_per_share": "10", "cost_of_equity": "0.15", "perpetual_growth_rate": "0.04"}
STAGES = {"forecast_dividends_per_share": ["10", "11"], "cost_of_equity": "0.15", "terminal_growth_rate": "0.04"}
DCF = {"forecast_free_cash_flows": ["100", "110"], "wacc": "0.15", "terminal_growth_rate": "0.04", **CLAIMS}
PAIRS = {"x_observations": ["1", "2", "4"], "y_observations": ["2", "3", "7"]}
INPUTS = {
    "descriptive_statistics": {"observations": ["1", "2", "4"]},
    "pearson_correlation": PAIRS,
    "simple_linear_regression": PAIRS,
    "dcf-fcff": {**DCF, **CONTEXT},
    "dcf-scenarios": {"scenarios": [{"name": "Base", **DCF}]},
    "dcf-sensitivity": {"forecast_free_cash_flows": ["100"], "wacc_values": ["0.15", "0.16"],
                        "terminal_growth_rates": ["0.03", "0.04"], **CLAIMS},
    "ddm-gordon-growth": {**GORDON, **CONTEXT},
    "ddm-gordon-growth-scenarios": {"scenarios": [{"name": "Base", **GORDON}]},
    "ddm-gordon-growth-sensitivity": {"next_dividend_per_share": "10", **AXES},
    "ddm-multistage": {**STAGES, **CONTEXT},
    "ddm-multistage-scenarios": {"scenarios": [{"name": "Base", **STAGES}]},
    "ddm-multistage-sensitivity": {"forecast_dividends_per_share": ["10", "11"], **AXES},
    "asset-based-net-asset-value": {"total_assets": "500", "total_liabilities": "200", "preferred_claims": "0",
                                    "non_controlling_interest": "0", "diluted_shares": "100"},
}


def test_every_listed_method_has_an_example():
    assert METHODS.keys() == INPUTS.keys()


@pytest.mark.parametrize("key", METHODS)
def test_the_engine_takes_exactly_the_listed_fields_and_repeats_itself(key):
    assert set(METHODS[key]["fields"]) == set(INPUTS[key])
    client = TestClient(app, headers={"x-tei-api-key": "test-service-secret"})
    first, again = (client.post(f"/api/v1/calculations/{METHODS[key]['path']}", json=INPUTS[key]) for _ in range(2))
    assert first.status_code == 200, first.text
    assert first.json()["result"] == again.json()["result"]
    assert first.json()["methodology_version"] == again.json()["methodology_version"]
