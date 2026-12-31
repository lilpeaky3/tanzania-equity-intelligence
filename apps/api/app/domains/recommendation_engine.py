"""Transparent rule-based equity recommendations from explicitly supplied metrics.

The engine does not fetch, derive, or persist observations. Callers must provide
dated outputs from TEI calculations with their source references.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from enum import StrEnum
from typing import Any

from .quantitative_finance.cost_of_capital import (
    CalculationInputError,
    _finite_decimal,
)

METHOD_VERSION = "1.1.0"
_ZERO = Decimal("0")
_ONE = Decimal("1")
_HUNDRED = Decimal("100")
_WEIGHTS = {
    "valuation": Decimal("35"),
    "financial_quality": Decimal("25"),
    "dividends": Decimal("15"),
    "market_trend": Decimal("10"),
    "liquidity_risk": Decimal("15"),
}
_MINIMUM_COVERAGE = Decimal("70")
_REQUIRED_CATEGORIES = ("valuation", "financial_quality")
_BUY_THRESHOLD = Decimal("75")
_HOLD_THRESHOLD = Decimal("45")


class RecommendationAction(StrEnum):
    BUY = "BUY"
    HOLD = "HOLD"
    SELL = "SELL"
    INSUFFICIENT_DATA = "INSUFFICIENT DATA"


@dataclass(frozen=True, slots=True)
class RecommendationInput:
    issuer_code: str
    company_name: str
    as_of: datetime
    valuation_upside_pct: Decimal | None = None
    issuer_business_type: str | None = None
    valuation_observed_at: datetime | None = None
    valuation_source_reference: str | None = None
    valuation_fair_value_per_share: Decimal | None = None
    valuation_current_share_price: Decimal | None = None
    valuation_currency_code: str | None = None
    valuation_price_observed_at: datetime | None = None
    valuation_price_source_reference: str | None = None
    return_on_equity_pct: Decimal | None = None
    debt_to_equity: Decimal | None = None
    financial_quality_observed_at: datetime | None = None
    financial_quality_source_reference: str | None = None
    dividend_yield_pct: Decimal | None = None
    dividends_observed_at: datetime | None = None
    dividends_source_reference: str | None = None
    price_trend_pct: Decimal | None = None
    market_trend_observed_at: datetime | None = None
    market_trend_source_reference: str | None = None
    zero_trading_day_ratio: Decimal | None = None
    amihud_illiquidity_per_tzs_million: Decimal | None = None
    liquidity_observed_at: datetime | None = None
    liquidity_source_reference: str | None = None

    def __post_init__(self) -> None:
        if not isinstance(self.issuer_code, str) or not self.issuer_code.strip():
            raise CalculationInputError("issuer_code must be non-empty.")
        if self.issuer_code != self.issuer_code.strip() or self.issuer_code.upper() != self.issuer_code:
            raise CalculationInputError("issuer_code must be trimmed and uppercase.")
        if not isinstance(self.company_name, str) or not self.company_name.strip():
            raise CalculationInputError("company_name must be non-empty.")
        if self.company_name != self.company_name.strip():
            raise CalculationInputError("company_name must be trimmed.")
        _validate_timestamp("as_of", self.as_of)
        if self.issuer_business_type is not None and self.issuer_business_type not in {"BANK", "NON_BANK"}:
            raise CalculationInputError("issuer_business_type must be BANK or NON_BANK when supplied.")

        numeric_fields = (
            "valuation_upside_pct",
            "valuation_fair_value_per_share",
            "valuation_current_share_price",
            "return_on_equity_pct",
            "debt_to_equity",
            "dividend_yield_pct",
            "price_trend_pct",
            "zero_trading_day_ratio",
            "amihud_illiquidity_per_tzs_million",
        )
        for field_name in numeric_fields:
            value = getattr(self, field_name)
            if value is not None:
                _finite_decimal(field_name, value)
        if self.debt_to_equity is not None and self.debt_to_equity < _ZERO:
            raise CalculationInputError("debt_to_equity must be non-negative.")
        if (
            self.valuation_fair_value_per_share is not None
            and self.valuation_fair_value_per_share <= _ZERO
        ):
            raise CalculationInputError("valuation_fair_value_per_share must be positive.")
        if (
            self.valuation_current_share_price is not None
            and self.valuation_current_share_price <= _ZERO
        ):
            raise CalculationInputError("valuation_current_share_price must be positive.")
        if self.dividend_yield_pct is not None and self.dividend_yield_pct < _ZERO:
            raise CalculationInputError("dividend_yield_pct must be non-negative.")
        if self.zero_trading_day_ratio is not None and not _ZERO <= self.zero_trading_day_ratio <= _ONE:
            raise CalculationInputError("zero_trading_day_ratio must be between 0 and 1.")
        if (
            self.amihud_illiquidity_per_tzs_million is not None
            and self.amihud_illiquidity_per_tzs_million < _ZERO
        ):
            raise CalculationInputError(
                "amihud_illiquidity_per_tzs_million must be non-negative."
            )

        has_direct_upside = self.valuation_upside_pct is not None
        if has_direct_upside:
            raise CalculationInputError("Typed valuation upside is not accepted; supply fair value per share and current share price.")
        has_fair_value = self.valuation_fair_value_per_share is not None
        has_current_price = self.valuation_current_share_price is not None
        if has_direct_upside and (has_fair_value or has_current_price):
            raise CalculationInputError(
                "Supply either valuation_upside_pct or fair value and current price, not both."
            )
        if has_fair_value != has_current_price:
            raise CalculationInputError(
                "valuation_fair_value_per_share and valuation_current_share_price must be supplied together."
            )
        self._validate_group(
            "valuation",
            (self.valuation_upside_pct,) if not has_fair_value else (self.valuation_fair_value_per_share,),
            self.valuation_observed_at,
            self.valuation_source_reference,
        )
        if has_fair_value:
            if (
                not isinstance(self.valuation_currency_code, str)
                or len(self.valuation_currency_code) != 3
                or not self.valuation_currency_code.isalpha()
                or self.valuation_currency_code.upper() != self.valuation_currency_code
            ):
                raise CalculationInputError(
                    "valuation_currency_code must be a three-letter uppercase currency code with fair value inputs."
                )
            _validate_timestamp("valuation_price_observed_at", self.valuation_price_observed_at)
            if self.valuation_price_observed_at > self.as_of:
                raise CalculationInputError("valuation_price_observed_at cannot be after as_of.")
            if not isinstance(self.valuation_price_source_reference, str) or not self.valuation_price_source_reference.strip():
                raise CalculationInputError(
                    "valuation_price_source_reference is required with valuation_current_share_price."
                )
            if self.valuation_price_source_reference != self.valuation_price_source_reference.strip():
                raise CalculationInputError("valuation_price_source_reference must be trimmed.")
        elif (
            self.valuation_price_observed_at is not None
            or self.valuation_price_source_reference is not None
            or self.valuation_currency_code is not None
        ):
            raise CalculationInputError(
                "Market-price metadata cannot be supplied without fair value and current price."
            )
        self._validate_group(
            "financial_quality",
            (self.return_on_equity_pct, self.debt_to_equity),
            self.financial_quality_observed_at,
            self.financial_quality_source_reference,
        )
        self._validate_group(
            "dividends",
            (self.dividend_yield_pct,),
            self.dividends_observed_at,
            self.dividends_source_reference,
        )
        self._validate_group(
            "market_trend",
            (self.price_trend_pct,),
            self.market_trend_observed_at,
            self.market_trend_source_reference,
        )
        never_traded = (
            self.zero_trading_day_ratio == _ONE
            and self.amihud_illiquidity_per_tzs_million is None
        )
        self._validate_group(
            "liquidity_risk",
            (self.zero_trading_day_ratio,)
            if never_traded
            else (self.zero_trading_day_ratio, self.amihud_illiquidity_per_tzs_million),
            self.liquidity_observed_at,
            self.liquidity_source_reference,
        )

        freshness_limits = (
            ("valuation_observed_at", self.valuation_observed_at, 180),
            ("valuation_price_observed_at", self.valuation_price_observed_at, 10),
            ("financial_quality_observed_at", self.financial_quality_observed_at, 550),
            ("dividends_observed_at", self.dividends_observed_at, 550),
            ("market_trend_observed_at", self.market_trend_observed_at, 10),
            ("liquidity_observed_at", self.liquidity_observed_at, 10),
        )
        for field_name, observed_at, maximum_age_days in freshness_limits:
            if observed_at is not None and self.as_of - observed_at > timedelta(days=maximum_age_days):
                raise CalculationInputError(
                    f"{field_name} is stale; maximum permitted age is {maximum_age_days} days."
                )

    def _validate_group(
        self,
        name: str,
        values: tuple[Decimal | None, ...],
        observed_at: datetime | None,
        source_reference: str | None,
    ) -> None:
        populated = tuple(value is not None for value in values)
        if not any(populated):
            if observed_at is not None or source_reference is not None:
                raise CalculationInputError(
                    f"{name} metadata cannot be supplied without metric values."
                )
            return
        if not all(populated):
            raise CalculationInputError(f"All {name} metrics must be supplied together.")
        _validate_timestamp(f"{name}_observed_at", observed_at)
        if observed_at > self.as_of:
            raise CalculationInputError(f"{name}_observed_at cannot be after as_of.")
        if not isinstance(source_reference, str) or not source_reference.strip():
            raise CalculationInputError(f"{name}_source_reference is required with metric values.")
        if source_reference != source_reference.strip():
            raise CalculationInputError(f"{name}_source_reference must be trimmed.")


@dataclass(frozen=True, slots=True)
class RecommendationMetric:
    name: str
    value: Decimal
    unit: str
    observed_at: datetime
    source_reference: str


@dataclass(frozen=True, slots=True)
class RecommendationCategory:
    name: str
    weight_pct: Decimal
    score: Decimal | None
    weighted_contribution: Decimal | None
    explanation: str
    thresholds: dict[str, str]
    metrics: tuple[RecommendationMetric, ...]


@dataclass(frozen=True, slots=True)
class RecommendationResult:
    issuer_code: str
    company_name: str
    action: RecommendationAction
    score: Decimal | None
    confidence_pct: Decimal
    data_coverage_pct: Decimal
    as_of: datetime
    methodology_version: str
    categories: tuple[RecommendationCategory, ...]
    reasons: tuple[str, ...]
    thresholds: dict[str, Any]
    disclaimer: str = (
        "Educational model signal based on supplied inputs. "
        "Not personalised investment advice."
    )


def _validate_timestamp(name: str, value: datetime | None) -> None:
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise CalculationInputError(f"{name} must include a timezone.")


def _rounded(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _band(value: Decimal, levels: tuple[tuple[Decimal, Decimal], ...]) -> Decimal:
    for boundary, score in levels:
        if value >= boundary:
            return score
    return _ZERO


def _lower_is_better_band(
    value: Decimal, levels: tuple[tuple[Decimal, Decimal], ...]
) -> Decimal:
    for boundary, score in levels:
        if value <= boundary:
            return score
    return _ZERO


def calculate_recommendation(inputs: RecommendationInput) -> RecommendationResult:
    """Score one issuer from explicitly sourced TEI calculation outputs."""
    if not isinstance(inputs, RecommendationInput):
        raise CalculationInputError("inputs must be a RecommendationInput.")

    valuation_levels = (
        (Decimal("30"), Decimal("100")),
        (Decimal("15"), Decimal("80")),
        (Decimal("5"), Decimal("60")),
        (Decimal("-10"), Decimal("40")),
        (Decimal("-20"), Decimal("20")),
    )
    roe_levels = (
        (Decimal("15"), Decimal("100")),
        (Decimal("10"), Decimal("80")),
        (Decimal("5"), Decimal("60")),
        (_ZERO, Decimal("40")),
    )
    leverage_levels = (
        (Decimal("0.5"), Decimal("100")),
        (Decimal("1"), Decimal("80")),
        (Decimal("1.5"), Decimal("60")),
        (Decimal("2"), Decimal("40")),
    )
    dividend_levels = (
        (Decimal("6"), Decimal("100")),
        (Decimal("4"), Decimal("80")),
        (Decimal("2"), Decimal("60")),
        (_ZERO, Decimal("40")),
    )
    trend_levels = (
        (Decimal("15"), Decimal("100")),
        (Decimal("5"), Decimal("80")),
        (_ZERO, Decimal("60")),
        (Decimal("-10"), Decimal("40")),
    )
    zero_trading_levels = (
        (Decimal("0.05"), Decimal("100")),
        (Decimal("0.15"), Decimal("80")),
        (Decimal("0.30"), Decimal("60")),
        (Decimal("0.50"), Decimal("40")),
    )
    amihud_levels = (
        (Decimal("0.01"), Decimal("100")),
        (Decimal("0.10"), Decimal("80")),
        (Decimal("1"), Decimal("60")),
        (Decimal("5"), Decimal("40")),
    )

    categories: list[RecommendationCategory] = []

    def add_category(
        name: str,
        score: Decimal | None,
        explanation: str,
        threshold_text: dict[str, str],
        metrics: tuple[RecommendationMetric, ...],
    ) -> None:
        categories.append(RecommendationCategory(
            name=name,
            weight_pct=_WEIGHTS[name],
            score=_rounded(score) if score is not None else None,
            weighted_contribution=(
                _rounded(score * _WEIGHTS[name] / _HUNDRED)
                if score is not None else None
            ),
            explanation=explanation,
            thresholds=threshold_text,
            metrics=metrics,
        ))

    def metric(name: str, value: Decimal, unit: str, date: datetime, source: str):
        return RecommendationMetric(name, value, unit, date, source)

    valuation_upside = inputs.valuation_upside_pct
    valuation_metrics: tuple[RecommendationMetric, ...] = ()
    if inputs.valuation_fair_value_per_share is not None:
        valuation_upside = (
            inputs.valuation_fair_value_per_share
            / inputs.valuation_current_share_price
            - _ONE
        ) * _HUNDRED
        valuation_metrics = (
            metric(
                "intrinsic_value_per_share",
                inputs.valuation_fair_value_per_share,
                f"{inputs.valuation_currency_code} per share",
                inputs.valuation_observed_at,
                inputs.valuation_source_reference,
            ),
            metric(
                "current_share_price",
                inputs.valuation_current_share_price,
                f"{inputs.valuation_currency_code} per share",
                inputs.valuation_price_observed_at,
                inputs.valuation_price_source_reference,
            ),
        )

    if valuation_upside is None:
        add_category(
            "valuation", None, "Insufficient data: no sourced valuation upside is available.",
            {"score_bands": "100 >=30%; 80 >=15%; 60 >=5%; 40 >=-10%; 20 >=-20%; otherwise 0"},
            (),
        )
    else:
        score = _band(valuation_upside, valuation_levels)
        add_category(
            "valuation", score,
            f"Valuation upside of {_rounded(valuation_upside)}% maps to a score of {score:.0f}/100.",
            {"score_bands": "100 >=30%; 80 >=15%; 60 >=5%; 40 >=-10%; 20 >=-20%; otherwise 0"},
            (
                metric(
                    "valuation_upside",
                    valuation_upside,
                    "%",
                    inputs.valuation_price_observed_at or inputs.valuation_observed_at,
                    inputs.valuation_source_reference,
                ),
                *valuation_metrics,
            ),
        )

    if inputs.issuer_business_type == "BANK":
        add_category(
            "financial_quality", None,
            "Insufficient data: bank-specific capital adequacy and asset-quality measures are not yet supported.",
            {"required_for_banks": "Validated capital adequacy and asset-quality measures; debt-to-equity is not applied."},
            (),
        )
    elif inputs.return_on_equity_pct is None:
        add_category(
            "financial_quality", None,
            "Insufficient data: both ROE and debt-to-equity are required.",
            {"roe_score_bands": "100 >=15%; 80 >=10%; 60 >=5%; 40 >=0%; otherwise 0",
             "debt_to_equity_score_bands": "100 <=0.5; 80 <=1; 60 <=1.5; 40 <=2; otherwise 0",
             "combination": "Arithmetic mean of the ROE and debt-to-equity scores"},
            (),
        )
    else:
        roe_score = _band(inputs.return_on_equity_pct, roe_levels)
        leverage_score = _lower_is_better_band(inputs.debt_to_equity, leverage_levels)
        score = (roe_score + leverage_score) / Decimal("2")
        add_category(
            "financial_quality", score,
            f"ROE scores {roe_score:.0f}/100 and debt-to-equity scores {leverage_score:.0f}/100; their mean is {score:.0f}/100.",
            {"roe_score_bands": "100 >=15%; 80 >=10%; 60 >=5%; 40 >=0%; otherwise 0",
             "debt_to_equity_score_bands": "100 <=0.5; 80 <=1; 60 <=1.5; 40 <=2; otherwise 0",
             "combination": "Arithmetic mean of the ROE and debt-to-equity scores"},
            (
                metric("return_on_equity", inputs.return_on_equity_pct, "%", inputs.financial_quality_observed_at, inputs.financial_quality_source_reference),
                metric("debt_to_equity", inputs.debt_to_equity, "ratio", inputs.financial_quality_observed_at, inputs.financial_quality_source_reference),
            ),
        )

    if inputs.dividend_yield_pct is None:
        add_category(
            "dividends", None, "Insufficient data: no sourced dividend yield is available.",
            {"score_bands": "100 >=6%; 80 >=4%; 60 >=2%; 40 >0%; otherwise 0"},
            (),
        )
    else:
        score = (
            _ZERO
            if inputs.dividend_yield_pct == _ZERO
            else _band(inputs.dividend_yield_pct, dividend_levels)
        )
        add_category(
            "dividends", score,
            f"Dividend yield of {inputs.dividend_yield_pct}% maps to a score of {score:.0f}/100.",
            {"score_bands": "100 >=6%; 80 >=4%; 60 >=2%; 40 >0%; otherwise 0"},
            (metric("dividend_yield", inputs.dividend_yield_pct, "%", inputs.dividends_observed_at, inputs.dividends_source_reference),),
        )

    if inputs.price_trend_pct is None:
        add_category(
            "market_trend", None, "Insufficient data: no sourced 90-day price trend is available.",
            {"score_bands": "100 >=15%; 80 >=5%; 60 >=0%; 40 >=-10%; otherwise 0"},
            (),
        )
    else:
        score = _band(inputs.price_trend_pct, trend_levels)
        add_category(
            "market_trend", score,
            f"90-day price trend of {inputs.price_trend_pct}% maps to a score of {score:.0f}/100.",
            {"score_bands": "100 >=15%; 80 >=5%; 60 >=0%; 40 >=-10%; otherwise 0"},
            (metric("price_trend_90d", inputs.price_trend_pct, "%", inputs.market_trend_observed_at, inputs.market_trend_source_reference),),
        )

    if inputs.zero_trading_day_ratio is None:
        add_category(
            "liquidity_risk", None,
            "Insufficient data: zero-trading ratio and Amihud illiquidity are both required.",
            {"zero_trading_ratio_score_bands": "100 <=5%; 80 <=15%; 60 <=30%; 40 <=50%; otherwise 0",
             "amihud_score_bands": "100 <=0.01; 80 <=0.1; 60 <=1; 40 <=5; otherwise 0",
             "combination": "Arithmetic mean of the two lower-is-better scores"},
            (),
        )
    elif inputs.amihud_illiquidity_per_tzs_million is None:
        add_category(
            "liquidity_risk", _ZERO,
            "No trades in the observed sessions, so liquidity scores 0/100.",
            {"rule": "A share with no trades in the observed sessions scores 0"},
            (
                metric("zero_trading_day_ratio", inputs.zero_trading_day_ratio * _HUNDRED, "%", inputs.liquidity_observed_at, inputs.liquidity_source_reference),
            ),
        )
    else:
        zero_score = _lower_is_better_band(inputs.zero_trading_day_ratio, zero_trading_levels)
        amihud_score = _lower_is_better_band(
            inputs.amihud_illiquidity_per_tzs_million, amihud_levels
        )
        score = (zero_score + amihud_score) / Decimal("2")
        add_category(
            "liquidity_risk", score,
            f"Zero-trading ratio scores {zero_score:.0f}/100 and Amihud illiquidity scores {amihud_score:.0f}/100; their mean is {score:.0f}/100.",
            {"zero_trading_ratio_score_bands": "100 <=5%; 80 <=15%; 60 <=30%; 40 <=50%; otherwise 0",
             "amihud_score_bands": "100 <=0.01; 80 <=0.1; 60 <=1; 40 <=5; otherwise 0",
             "combination": "Arithmetic mean of the two lower-is-better scores"},
            (
                metric("zero_trading_day_ratio", inputs.zero_trading_day_ratio * _HUNDRED, "%", inputs.liquidity_observed_at, inputs.liquidity_source_reference),
                metric("amihud_illiquidity_per_tzs_million", inputs.amihud_illiquidity_per_tzs_million, "per TZS million", inputs.liquidity_observed_at, inputs.liquidity_source_reference),
            ),
        )

    scored = [category for category in categories if category.score is not None]
    covered_weight = sum((category.weight_pct for category in scored), _ZERO)
    coverage_pct = _rounded(covered_weight)
    required_missing = [
        name for name in _REQUIRED_CATEGORIES
        if next(item for item in categories if item.name == name).score is None
    ]
    reasons = [category.explanation for category in categories]
    insufficient_reasons: list[str] = []
    if required_missing:
        insufficient_reasons.append(
            f"Required category data is missing: {', '.join(required_missing)}."
        )
    if covered_weight < _MINIMUM_COVERAGE:
        insufficient_reasons.append(
            f"Only {coverage_pct}% of factor weight is covered; at least {_MINIMUM_COVERAGE}% is required."
        )

    if insufficient_reasons:
        action = RecommendationAction.INSUFFICIENT_DATA
        total_score = None
        reasons.extend(insufficient_reasons)
    else:
        total_score = _rounded(
            sum((item.score * item.weight_pct for item in scored), _ZERO)
            / covered_weight
        )
        if total_score >= _BUY_THRESHOLD:
            action = RecommendationAction.BUY
        elif total_score >= _HOLD_THRESHOLD:
            action = RecommendationAction.HOLD
        else:
            action = RecommendationAction.SELL
        reasons.append(
            f"{action.value}: weighted score {total_score}/100, based on {coverage_pct}% data coverage."
        )

    return RecommendationResult(
        issuer_code=inputs.issuer_code,
        company_name=inputs.company_name,
        action=action,
        score=total_score,
        confidence_pct=coverage_pct,
        data_coverage_pct=coverage_pct,
        as_of=inputs.as_of,
        methodology_version=METHOD_VERSION,
        categories=tuple(categories),
        reasons=tuple(reasons),
        thresholds={
            "action_score_bands": {
                "BUY": "score >= 75",
                "HOLD": "45 <= score < 75",
                "SELL": "score < 45",
            },
            "minimum_data_coverage_pct": str(_MINIMUM_COVERAGE),
            "required_categories": list(_REQUIRED_CATEGORIES),
            "maximum_data_age_days": {"prices_trend_liquidity": 10, "valuation": 180, "annual_results_dividends": 550},
            "weighting": {name: str(weight) for name, weight in _WEIGHTS.items()},
            "score_formula": "Weighted mean of available category scores, normalized by available category weight.",
            "confidence_formula": "Confidence equals the percentage of the total factor weight with complete, dated, sourced inputs; it is not a probability of return.",
        },
    )
