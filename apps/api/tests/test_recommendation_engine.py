from datetime import datetime, timezone
from decimal import Decimal

import pytest

from app.domains.quantitative_finance.cost_of_capital import CalculationInputError
from app.domains.recommendation_engine import (
    RecommendationAction,
    RecommendationInput,
    calculate_recommendation,
)

D = Decimal
AS_OF = datetime(2026, 12, 15, 12, tzinfo=timezone.utc)
OBSERVED_AT = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)


def full_input(**overrides):
    upside = overrides.pop("valuation_upside_pct", D("30"))
    values = {
        "issuer_code": "TBL",
        "company_name": "TBL",
        "as_of": AS_OF,
        "valuation_fair_value_per_share": D("130"),
        "valuation_current_share_price": D("100"),
        "valuation_currency_code": "TZS",
        "valuation_observed_at": OBSERVED_AT,
        "valuation_source_reference": "DCF run 17",
        "valuation_price_observed_at": OBSERVED_AT,
        "valuation_price_source_reference": "DSE close",
        "return_on_equity_pct": D("15"),
        "debt_to_equity": D("0.5"),
        "financial_quality_observed_at": OBSERVED_AT,
        "financial_quality_source_reference": "Approved financial statements",
        "dividend_yield_pct": D("6"),
        "dividends_observed_at": OBSERVED_AT,
        "dividends_source_reference": "Approved dividend data",
        "price_trend_pct": D("15"),
        "market_trend_observed_at": OBSERVED_AT,
        "market_trend_source_reference": "Observed daily bars",
        "zero_trading_day_ratio": D("0.05"),
        "amihud_illiquidity_per_tzs_million": D("0.01"),
        "liquidity_observed_at": OBSERVED_AT,
        "liquidity_source_reference": "TEI equity liquidity calculation",
    }
    if upside is not None:
        values["valuation_fair_value_per_share"] = (
            D("100") * (D("1") + D(upside) / D("100"))
        )
    return RecommendationInput(**(values | overrides))


def test_complete_high_quality_inputs_produce_buy_with_transparent_weights():
    result = calculate_recommendation(full_input())

    assert result.action is RecommendationAction.BUY
    assert result.score == D("100.00")
    assert result.confidence_pct == D("100.00")
    assert result.methodology_version == "1.1.0"
    assert [category.weight_pct for category in result.categories] == [
        D("35"), D("25"), D("15"), D("10"), D("15")
    ]
    assert result.categories[0].metrics[0].source_reference == "DCF run 17"
    assert result.thresholds["weighting"]["valuation"] == "35"
    assert "confidence_formula" in result.thresholds


def test_fully_low_metrics_produce_sell_and_category_explanations():
    result = calculate_recommendation(full_input(
        valuation_upside_pct=D("-20"),
        return_on_equity_pct=D("-1"),
        debt_to_equity=D("3"),
        dividend_yield_pct=D("0"),
        price_trend_pct=D("-11"),
        zero_trading_day_ratio=D("0.6"),
        amihud_illiquidity_per_tzs_million=D("6"),
    ))

    assert result.action is RecommendationAction.SELL
    assert result.score == D("7.00")
    assert all(category.explanation for category in result.categories)
    assert result.categories[3].score == D("0.00")


def test_hold_result_uses_original_weights_and_renormalizes_missing_dividend():
    result = calculate_recommendation(full_input(
        valuation_upside_pct=D("5"),
        return_on_equity_pct=D("5"),
        debt_to_equity=D("1.5"),
        dividend_yield_pct=None,
        dividends_observed_at=None,
        dividends_source_reference=None,
        price_trend_pct=D("0"),
        zero_trading_day_ratio=D("0.3"),
        amihud_illiquidity_per_tzs_million=D("1"),
    ))

    assert result.action is RecommendationAction.HOLD
    assert result.score == D("60.00")
    assert result.data_coverage_pct == D("85.00")
    assert result.categories[2].score is None
    assert result.categories[2].weight_pct == D("15")


def test_buy_and_hold_cutoffs_are_inclusive_at_the_documented_scores():
    buy = calculate_recommendation(full_input(
        valuation_upside_pct=D("20"),
        return_on_equity_pct=D("5"),
        debt_to_equity=D("1.5"),
        dividend_yield_pct=D("4"),
        price_trend_pct=D("7"),
        zero_trading_day_ratio=D("0.1"),
        amihud_illiquidity_per_tzs_million=D("0.05"),
    ))
    hold = calculate_recommendation(full_input(
        valuation_upside_pct=D("-10"),
        return_on_equity_pct=D("5"),
        debt_to_equity=D("1.5"),
        dividend_yield_pct=D("0.1"),
        price_trend_pct=D("-10"),
        zero_trading_day_ratio=D("0.5"),
        amihud_illiquidity_per_tzs_million=D("5"),
    ))

    assert buy.score == D("75.00")
    assert buy.action is RecommendationAction.BUY
    assert hold.score == D("45.00")
    assert hold.action is RecommendationAction.HOLD


def test_dcf_fair_value_bridge_derives_upside_and_preserves_quote_lineage():
    result = calculate_recommendation(full_input(
        valuation_upside_pct=None,
        valuation_fair_value_per_share=D("120.00"),
        valuation_current_share_price=D("100"),
        valuation_currency_code="TZS",
        valuation_price_observed_at=datetime(2026, 12, 15, 10, tzinfo=timezone.utc),
        valuation_price_source_reference="DSE close 100 TZS",
    ))

    valuation = result.categories[0]
    assert valuation.score == D("80.00")
    assert valuation.metrics[0].value == D("20.00")
    assert valuation.metrics[1].value == D("120.00")
    assert valuation.metrics[1].unit == "TZS per share"
    assert valuation.metrics[1].source_reference == "DCF run 17"
    assert valuation.metrics[2].value == D("100")
    assert valuation.metrics[2].observed_at == datetime(
        2026, 12, 15, 10, tzinfo=timezone.utc
    )
    assert valuation.metrics[2].source_reference == "DSE close 100 TZS"


def test_missing_required_factors_return_insufficient_data_and_no_total_score():
    result = calculate_recommendation(RecommendationInput(
        issuer_code="TBL",
        company_name="TBL",
        as_of=AS_OF,
        dividend_yield_pct=D("0"),
        dividends_observed_at=OBSERVED_AT,
        dividends_source_reference="Dividend register",
    ))

    assert result.action is RecommendationAction.INSUFFICIENT_DATA
    assert result.score is None
    assert result.confidence_pct == D("15.00")
    assert any("valuation, financial_quality" in reason for reason in result.reasons)


def test_partial_or_future_dated_metrics_fail_closed():
    with pytest.raises(CalculationInputError, match="All financial_quality metrics"):
        full_input(debt_to_equity=None)

    with pytest.raises(CalculationInputError, match="cannot be after as_of"):
        full_input(valuation_observed_at=datetime(2026, 12, 16, tzinfo=timezone.utc))

    with pytest.raises(CalculationInputError, match="must be supplied together"):
        full_input(
            valuation_upside_pct=None,
            valuation_fair_value_per_share=D("120"),
            valuation_current_share_price=None,
            valuation_currency_code=None,
            valuation_price_observed_at=None,
            valuation_price_source_reference=None,
        )


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("zero_trading_day_ratio", D("1.1"), "between 0 and 1"),
        ("amihud_illiquidity_per_tzs_million", D("-0.1"), "non-negative"),
        ("debt_to_equity", D("-0.1"), "non-negative"),
    ],
)
def test_invalid_risk_and_leverage_metrics_are_rejected(field, value, message):
    with pytest.raises(CalculationInputError, match=message):
        full_input(**{field: value})


def test_typed_in_valuation_upside_is_rejected():
    with pytest.raises(CalculationInputError, match="Typed valuation upside is not accepted"):
        RecommendationInput(
            issuer_code="TBL", company_name="TBL", as_of=AS_OF,
            valuation_upside_pct=D("12"),
            valuation_observed_at=OBSERVED_AT,
            valuation_source_reference="manual",
        )


def test_bank_financial_quality_is_insufficient_until_bank_metrics_exist():
    result = calculate_recommendation(full_input(issuer_business_type="BANK"))
    category = next(item for item in result.categories if item.name == "financial_quality")
    assert category.score is None
    assert result.action is RecommendationAction.INSUFFICIENT_DATA
    assert "capital adequacy" in category.explanation


def test_freshness_limits_accept_exact_boundary_and_reject_older_observations():
    from datetime import timedelta
    calculate_recommendation(full_input(
        valuation_observed_at=AS_OF - timedelta(days=180),
        valuation_price_observed_at=AS_OF - timedelta(days=10),
        financial_quality_observed_at=AS_OF - timedelta(days=550),
        dividends_observed_at=AS_OF - timedelta(days=550),
        market_trend_observed_at=AS_OF - timedelta(days=10),
        liquidity_observed_at=AS_OF - timedelta(days=10),
    ))
    with pytest.raises(CalculationInputError, match="maximum permitted age is 10 days"):
        full_input(valuation_price_observed_at=AS_OF - timedelta(days=11))
    with pytest.raises(CalculationInputError, match="maximum permitted age is 180 days"):
        full_input(valuation_observed_at=AS_OF - timedelta(days=181))
    with pytest.raises(CalculationInputError, match="maximum permitted age is 550 days"):
        full_input(financial_quality_observed_at=AS_OF - timedelta(days=551))
