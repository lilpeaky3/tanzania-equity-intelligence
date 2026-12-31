from datetime import UTC, datetime, timedelta
from decimal import Decimal as D

import pytest

from app.domains.quantitative_finance.cost_of_capital import CalculationInputError
from app.domains.recommendation_engine import (
    RecommendationAction as Action,
    RecommendationInput,
    calculate_recommendation,
)

AS_OF = datetime(2026, 12, 24, tzinfo=UTC)
SEEN = datetime(2026, 12, 23, tzinfo=UTC)


def group(prefix, **metrics):
    return {
        **metrics,
        f"{prefix}_observed_at": SEEN,
        f"{prefix}_source_reference": "test-fixture",
    }


VALUATION = group(
    "valuation",
    valuation_fair_value_per_share=D("130"),
    valuation_current_share_price=D("100"),
    valuation_currency_code="TZS",
    valuation_price_observed_at=SEEN,
    valuation_price_source_reference="test-quote",
)
QUALITY = group(
    "financial_quality", return_on_equity_pct=D("15"), debt_to_equity=D("0.5")
)
DIVIDENDS = group("dividends", dividend_yield_pct=D("6"))
TREND = group("market_trend", price_trend_pct=D("15"))
LIQUIDITY = group(
    "liquidity",
    zero_trading_day_ratio=D("0.05"),
    amihud_illiquidity_per_tzs_million=D("0.01"),
)
ALL = (VALUATION, QUALITY, DIVIDENDS, TREND, LIQUIDITY)

ZERO_QUALITY = {"return_on_equity_pct": D("-0.01"), "debt_to_equity": D("2.01")}
ZERO_LIQUIDITY = {
    "zero_trading_day_ratio": D("0.51"),
    "amihud_illiquidity_per_tzs_million": D("5.01"),
}


def run(*groups, **overrides):
    values = {}
    for item in groups:
        values.update(item)
    values.update(overrides)
    upside = values.pop("valuation_upside_pct", None)
    if upside is not None:
        values["valuation_fair_value_per_share"] = D("100") * (D("1") + D(upside) / D("100"))
    return calculate_recommendation(
        RecommendationInput(
            issuer_code="TEST", company_name="Test Issuer", as_of=AS_OF, **values
        )
    )


def test_perfect_inputs_score_100():
    result = run(*ALL)
    assert (result.score, result.action) == (D("100.00"), Action.BUY)
    assert result.disclaimer == (
        "Educational model signal based on supplied inputs. "
        "Not personalised investment advice."
    )


@pytest.mark.parametrize(
    ("overrides", "expected", "action"),
    [
        ({"valuation_upside_pct": D("-20.01")}, "65.00", Action.HOLD),
        (ZERO_QUALITY, "75.00", Action.BUY),
        ({"dividend_yield_pct": D("0")}, "85.00", Action.BUY),
        ({"price_trend_pct": D("-10.01")}, "90.00", Action.BUY),
        (ZERO_LIQUIDITY, "85.00", Action.BUY),
    ],
)
def test_each_category_carries_its_agreed_weight(overrides, expected, action):
    result = run(*ALL, **overrides)
    assert (result.score, result.action) == (D(expected), action)


@pytest.mark.parametrize(
    ("trend", "expected", "action"),
    [("15", "45.00", Action.HOLD), ("5", "43.00", Action.SELL)],
)
def test_hold_and_sell_boundary(trend, expected, action):
    result = run(
        *ALL,
        **ZERO_QUALITY,
        **ZERO_LIQUIDITY,
        dividend_yield_pct=D("0"),
        price_trend_pct=D(trend),
    )
    assert (result.score, result.action) == (D(expected), action)


@pytest.mark.parametrize(
    ("groups", "coverage"),
    [
        ((VALUATION, QUALITY), "60.00"),
        ((QUALITY, DIVIDENDS, TREND, LIQUIDITY), "65.00"),
        ((VALUATION, DIVIDENDS, TREND, LIQUIDITY), "75.00"),
    ],
)
def test_insufficient_data(groups, coverage):
    result = run(*groups)
    assert result.action is Action.INSUFFICIENT_DATA
    assert result.score is None
    assert result.data_coverage_pct == D(coverage)


def test_exactly_70_percent_coverage_is_enough():
    result = run(VALUATION, QUALITY, TREND)
    assert (result.data_coverage_pct, result.action) == (D("70.00"), Action.BUY)


def test_partial_coverage_is_normalised():
    result = run(
        VALUATION,
        QUALITY,
        DIVIDENDS,
        valuation_upside_pct=D("0"),
        dividend_yield_pct=D("2"),
    )
    assert (result.score, result.action) == (D("64.00"), Action.HOLD)


@pytest.mark.parametrize(
    ("upside", "expected"),
    [
        ("30", "100"), ("29.99", "80"), ("15", "80"), ("14.99", "60"),
        ("5", "60"), ("4.99", "40"), ("-10", "40"), ("-10.01", "20"),
        ("-20", "20"), ("-20.01", "0"),
    ],
)
def test_valuation_bands(upside, expected):
    result = run(*ALL, valuation_upside_pct=D(upside))
    valuation = next(c for c in result.categories if c.name == "valuation")
    assert valuation.score == D(expected)


def test_future_observation_is_rejected():
    with pytest.raises(CalculationInputError):
        run(*ALL, valuation_observed_at=datetime(2026, 12, 25, tzinfo=UTC))


def test_bank_uses_insufficient_data_until_bank_specific_metrics_exist():
    result = run(*ALL, issuer_business_type="BANK")
    quality = next(c for c in result.categories if c.name == "financial_quality")
    assert quality.score is None
    assert result.action is Action.INSUFFICIENT_DATA


def test_exact_freshness_limits_are_accepted_and_one_day_older_is_rejected():
    result = run(
        *ALL,
        valuation_observed_at=AS_OF - timedelta(days=180),
        valuation_price_observed_at=AS_OF - timedelta(days=10),
        financial_quality_observed_at=AS_OF - timedelta(days=550),
        dividends_observed_at=AS_OF - timedelta(days=550),
        market_trend_observed_at=AS_OF - timedelta(days=10),
        liquidity_observed_at=AS_OF - timedelta(days=10),
    )
    assert result.action is Action.BUY
    with pytest.raises(CalculationInputError, match="maximum permitted age is 10 days"):
        run(*ALL, valuation_price_observed_at=AS_OF - timedelta(days=11))
    with pytest.raises(CalculationInputError, match="maximum permitted age is 180 days"):
        run(*ALL, valuation_observed_at=AS_OF - timedelta(days=181))
    with pytest.raises(CalculationInputError, match="maximum permitted age is 550 days"):
        run(*ALL, financial_quality_observed_at=AS_OF - timedelta(days=551))


def test_manual_upside_is_rejected_even_if_sourced():
    with pytest.raises(CalculationInputError, match="Typed valuation upside is not accepted"):
        RecommendationInput(
            issuer_code="TEST",
            company_name="Test Issuer",
            as_of=AS_OF,
            valuation_upside_pct=D("12"),
            valuation_observed_at=SEEN,
            valuation_source_reference="manual",
        )


def test_share_that_never_trades_scores_zero_for_liquidity():
    result = run(
        *ALL,
        zero_trading_day_ratio=D("1"),
        amihud_illiquidity_per_tzs_million=None,
    )
    assert (result.score, result.data_coverage_pct) == (D("85.00"), D("100.00"))
    liquidity = next(c for c in result.categories if c.name == "liquidity_risk")
    assert liquidity.score == D("0.00")
    assert len(liquidity.metrics) == 1
