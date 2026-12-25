"""Versioned, stateless HTTP boundary for deterministic TEI calculations.

This layer deliberately performs no market-data retrieval, persistence, or
assumption inference. Decimal outputs are serialized as strings to preserve
financial precision across the JSON boundary.
"""
from dataclasses import fields, is_dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from enum import Enum
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app.domains.fixed_income.bond_pricing import (
    BondCashFlow,
    calculate_bond_price,
    solve_yield_to_maturity,
)
from app.domains.fixed_income.day_count import DayCountConvention
from app.domains.fixed_income.risk_measures import calculate_bond_risk_measures
from app.domains.quantitative_finance.cost_of_capital import (
    CalculationInputError,
    calculate_capm,
    calculate_wacc,
)
from app.domains.quantitative_finance.discounted_cash_flow import calculate_dcf
from app.domains.quantitative_finance.valuation_provenance import create_valuation_provenance
from app.domains.quantitative_finance.dividend_discount import (
    calculate_gordon_growth_ddm,
    calculate_multistage_ddm,
)
from app.domains.quantitative_finance.valuation_analysis import (
    DCFScenario,
    GordonDDMScenario,
    MultistageDDMScenario,
    calculate_dcf_scenarios,
    calculate_dcf_sensitivity,
    calculate_ddm_scenarios,
    calculate_gordon_growth_ddm_sensitivity,
    calculate_multistage_ddm_sensitivity,
)
from app.domains.quantitative_finance.stress_testing import (
    StressScenarioType,
    calculate_portfolio_stress,
)
from app.domains.recommendation_engine import (
    RecommendationInput,
    calculate_recommendation,
)

from app.domains.quantitative_finance.model_validation import (
    validate_benchmark_performance_result,
    validate_capm_result,
    validate_dcf_result,
    validate_wacc_result,
)
from app.domains.quantitative_finance.model_validation_integrations import (
    validate_bond_price_result,
    validate_bond_risk_measures_result,
    validate_credit_spread_risk_result,
    validate_portfolio_risk_result,
    validate_ytm_result,
)

router = APIRouter(prefix="/api/v1/calculations", tags=["calculations"])


class StrictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CAPMRequest(StrictRequest):
    risk_free_rate: Decimal
    beta: Decimal
    equity_risk_premium: Decimal


class WACCRequest(StrictRequest):
    market_value_of_equity: Decimal
    market_value_of_debt: Decimal
    cost_of_equity: Decimal
    pre_tax_cost_of_debt: Decimal
    corporate_tax_rate: Decimal


class DCFRequest(StrictRequest):
    forecast_free_cash_flows: list[Decimal] = Field(min_length=1, max_length=30)
    wacc: Decimal
    terminal_growth_rate: Decimal
    net_debt: Decimal
    diluted_shares: Decimal
    other_claims: Decimal = Decimal("0")
    non_operating_assets: Decimal = Decimal("0")


class ReproducibleDCFRequest(DCFRequest):
    valuation_date: date
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_references: list[str] = Field(default_factory=list, max_length=100)
    issuer_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")
    security_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")


class GordonDDMRequest(StrictRequest):
    next_dividend_per_share: Decimal
    cost_of_equity: Decimal
    perpetual_growth_rate: Decimal


class MultistageDDMRequest(StrictRequest):
    forecast_dividends_per_share: list[Decimal] = Field(min_length=1, max_length=30)
    cost_of_equity: Decimal
    terminal_growth_rate: Decimal


class DDMSensitivityRequest(StrictRequest):
    next_dividend_per_share: Decimal
    cost_of_equity_values: list[Decimal] = Field(min_length=2, max_length=30)
    growth_rates: list[Decimal] = Field(min_length=2, max_length=30)


class MultistageDDMSensitivityRequest(StrictRequest):
    forecast_dividends_per_share: list[Decimal] = Field(min_length=1, max_length=30)
    cost_of_equity_values: list[Decimal] = Field(min_length=2, max_length=30)
    growth_rates: list[Decimal] = Field(min_length=2, max_length=30)


class ReproducibleGordonDDMRequest(GordonDDMRequest):
    valuation_date: date
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_references: list[str] = Field(default_factory=list, max_length=100)
    issuer_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")
    security_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")


class ReproducibleMultistageDDMRequest(MultistageDDMRequest):
    valuation_date: date
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_references: list[str] = Field(default_factory=list, max_length=100)
    issuer_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")
    security_code: str | None = Field(default=None, min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")


class DCFSensitivityRequest(StrictRequest):
    forecast_free_cash_flows: list[Decimal] = Field(min_length=1, max_length=30)
    wacc_values: list[Decimal] = Field(min_length=2, max_length=30)
    terminal_growth_rates: list[Decimal] = Field(min_length=2, max_length=30)
    net_debt: Decimal
    diluted_shares: Decimal
    other_claims: Decimal = Decimal("0")
    non_operating_assets: Decimal = Decimal("0")


class DCFScenarioInput(StrictRequest):
    name: str = Field(min_length=1, max_length=80)
    forecast_free_cash_flows: list[Decimal] = Field(min_length=1, max_length=30)
    wacc: Decimal
    terminal_growth_rate: Decimal
    net_debt: Decimal
    diluted_shares: Decimal
    other_claims: Decimal = Decimal("0")
    non_operating_assets: Decimal = Decimal("0")


class DCFScenariosRequest(StrictRequest):
    scenarios: list[DCFScenarioInput] = Field(min_length=1, max_length=20)


class GordonDDMScenarioInput(StrictRequest):
    name: str = Field(min_length=1, max_length=80)
    next_dividend_per_share: Decimal
    cost_of_equity: Decimal
    perpetual_growth_rate: Decimal


class GordonDDMScenariosRequest(StrictRequest):
    scenarios: list[GordonDDMScenarioInput] = Field(min_length=1, max_length=20)


class MultistageDDMScenarioInput(StrictRequest):
    name: str = Field(min_length=1, max_length=80)
    forecast_dividends_per_share: list[Decimal] = Field(min_length=1, max_length=30)
    cost_of_equity: Decimal
    terminal_growth_rate: Decimal


class MultistageDDMScenariosRequest(StrictRequest):
    scenarios: list[MultistageDDMScenarioInput] = Field(min_length=1, max_length=20)


class PortfolioStressRequest(StrictRequest):
    scenario_id: str = Field(min_length=1, max_length=128)
    scenario_name: str = Field(min_length=1, max_length=256)
    scenario_type: StressScenarioType
    portfolio_value: Decimal
    weights: dict[str, Decimal] = Field(min_length=1, max_length=100)
    asset_shocks: dict[str, Decimal] = Field(min_length=1, max_length=100)
    source_reference: str | None = Field(default=None, max_length=2048)
    assumption_notes: str | None = Field(default=None, max_length=2048)


class CashFlowRequest(StrictRequest):
    payment_date: date
    amount: Decimal


class BondPriceRequest(StrictRequest):
    settlement_date: date
    cash_flows: list[CashFlowRequest] = Field(min_length=1, max_length=500)
    annual_effective_yield: Decimal
    convention: DayCountConvention


class YTMRequest(StrictRequest):
    settlement_date: date
    cash_flows: list[CashFlowRequest] = Field(min_length=1, max_length=500)
    dirty_price: Decimal
    convention: DayCountConvention
    price_tolerance: Decimal = Decimal("1e-20")
    max_iterations: int = Field(default=256, ge=1, le=1024)


class BondRiskRequest(StrictRequest):
    settlement_date: date
    cash_flows: list[CashFlowRequest] = Field(min_length=1, max_length=500)
    annual_effective_yield: Decimal
    convention: DayCountConvention


class BuyHoldSellRecommendationRequest(StrictRequest):
    issuer_code: str = Field(min_length=1, max_length=32, pattern=r"^[A-Z0-9._-]+$")
    company_name: str = Field(min_length=1, max_length=200)
    as_of: datetime
    issuer_business_type: str | None = Field(default=None, pattern=r"^(BANK|NON_BANK)$")
    valuation_observed_at: datetime | None = None
    valuation_source_reference: str | None = Field(default=None, max_length=2048)
    valuation_fair_value_per_share: Decimal | None = None
    valuation_current_share_price: Decimal | None = None
    valuation_currency_code: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    valuation_price_observed_at: datetime | None = None
    valuation_price_source_reference: str | None = Field(default=None, max_length=2048)
    return_on_equity_pct: Decimal | None = None
    debt_to_equity: Decimal | None = None
    financial_quality_observed_at: datetime | None = None
    financial_quality_source_reference: str | None = Field(default=None, max_length=2048)
    dividend_yield_pct: Decimal | None = None
    dividends_observed_at: datetime | None = None
    dividends_source_reference: str | None = Field(default=None, max_length=2048)
    price_trend_pct: Decimal | None = None
    market_trend_observed_at: datetime | None = None
    market_trend_source_reference: str | None = Field(default=None, max_length=2048)
    zero_trading_day_ratio: Decimal | None = None
    amihud_illiquidity_per_tzs_million: Decimal | None = None
    liquidity_observed_at: datetime | None = None
    liquidity_source_reference: str | None = Field(default=None, max_length=2048)


def _serialize(value: Any) -> Any:
    """Serialize result dataclasses without converting Decimal to binary float."""
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, (date,)):
        return value.isoformat()
    if isinstance(value, Enum):
        return value.value
    if is_dataclass(value) and not isinstance(value, type):
        return {field.name: _serialize(getattr(value, field.name)) for field in fields(value)}
    if isinstance(value, dict):
        return {str(key): _serialize(item) for key, item in value.items()}
    if isinstance(value, (tuple, list)):
        return [_serialize(item) for item in value]
    return value


def _validation_report(name: str, result: Any) -> Any | None:
    """Return a read-only model validation report for supported calculations."""
    validators = {
        "capm": validate_capm_result,
        "wacc": validate_wacc_result,
        "dcf": validate_dcf_result,
        "portfolio_risk": validate_portfolio_risk_result,
        "bond_price": validate_bond_price_result,
        "yield_to_maturity": validate_ytm_result,
        "bond_risk_measures": validate_bond_risk_measures_result,
        "credit_spread_risk": validate_credit_spread_risk_result,
        "benchmark_performance": validate_benchmark_performance_result,
    }
    validator = validators.get(name)
    return validator(result) if validator is not None else None


def _response(name: str, result: Any) -> JSONResponse:
    content = {
        "calculation": name,
        "methodology_version": getattr(result, "method_version", None) or getattr(result, "methodology_version", None) or "unversioned",
        "calculated_at": datetime.now(timezone.utc).isoformat(),
        "result": _serialize(result),
    }
    report = _validation_report(name, result)
    if report is not None:
        content["validation_report"] = _serialize(report)
    return JSONResponse(content=content)


def _calculate(name: str, operation: Any) -> JSONResponse:
    try:
        return _response(name, operation())
    except CalculationInputError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ArithmeticError as exc:
        raise HTTPException(
            status_code=422, detail="Inputs are outside the calculable range."
        ) from exc


def _cash_flows(items: list[CashFlowRequest]) -> tuple[BondCashFlow, ...]:
    return tuple(BondCashFlow(payment_date=item.payment_date, amount=item.amount) for item in items)


@router.post("/capm")
def capm(payload: CAPMRequest) -> JSONResponse:
    return _calculate("capm", lambda: calculate_capm(**payload.model_dump()))


@router.post("/wacc")
def wacc(payload: WACCRequest) -> JSONResponse:
    return _calculate("wacc", lambda: calculate_wacc(**payload.model_dump()))


@router.post("/dcf")
def dcf(payload: DCFRequest) -> JSONResponse:
    return _calculate("dcf", lambda: calculate_dcf(**payload.model_dump()))


@router.post("/dcf/reproducible")
def reproducible_dcf(payload: ReproducibleDCFRequest) -> JSONResponse:
    """Run FCFF DCF and return canonical input/result provenance without persistence."""
    try:
        calculation_inputs = payload.model_dump(
            exclude={"valuation_date", "currency_code", "source_references", "issuer_code", "security_code"}
        )
        provenance_inputs = {
            **calculation_inputs,
            "source_references": payload.source_references,
            "issuer_code": payload.issuer_code,
            "security_code": payload.security_code,
        }
        result = calculate_dcf(**calculation_inputs)
        provenance = create_valuation_provenance(
            model_name="FCFF DCF",
            method_version=result.method_version,
            valuation_date=payload.valuation_date,
            currency_code=payload.currency_code,
            inputs=provenance_inputs,
            result=result,
        )
        return JSONResponse(
            content={
                "calculation": "dcf",
                "methodology_version": result.method_version,
                "calculated_at": datetime.now(timezone.utc).isoformat(),
                "issuer_code": payload.issuer_code,
                "security_code": payload.security_code,
                "result": _serialize(result),
                "source_references": payload.source_references,
                "validation_report": _serialize(validate_dcf_result(result)),
                "provenance": {
                    "valuation_date": provenance.valuation_date.isoformat(),
                    "currency_code": provenance.currency_code,
                    "input_snapshot": provenance.input_snapshot,
                    "result_snapshot": provenance.result_snapshot,
                    "input_sha256": provenance.input_sha256,
                    "result_sha256": provenance.result_sha256,
                },
            }
        )
    except CalculationInputError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/ddm/gordon-growth")
def gordon_growth_ddm(payload: GordonDDMRequest) -> JSONResponse:
    return _calculate("ddm_gordon_growth", lambda: calculate_gordon_growth_ddm(**payload.model_dump()))


@router.post("/ddm/multistage")
def multistage_ddm(payload: MultistageDDMRequest) -> JSONResponse:
    return _calculate(
        "ddm_multistage",
        lambda: calculate_multistage_ddm(**payload.model_dump()),
    )


def _reproducible_ddm_response(
    *,
    payload: ReproducibleGordonDDMRequest | ReproducibleMultistageDDMRequest,
    model_name: str,
    calculation_name: str,
    operation: Any,
) -> JSONResponse:
    try:
        result = operation()
        calculation_inputs = payload.model_dump(
            exclude={"valuation_date", "currency_code", "source_references", "issuer_code", "security_code"}
        )
        provenance = create_valuation_provenance(
            model_name=model_name,
            method_version=result.method_version,
            valuation_date=payload.valuation_date,
            currency_code=payload.currency_code,
            inputs={
                **calculation_inputs,
                "source_references": payload.source_references,
                "issuer_code": payload.issuer_code,
                "security_code": payload.security_code,
            },
            result=result,
        )
        return JSONResponse(
            content={
                "calculation": calculation_name,
                "methodology_version": result.method_version,
                "calculated_at": datetime.now(timezone.utc).isoformat(),
                "issuer_code": payload.issuer_code,
                "security_code": payload.security_code,
                "result": _serialize(result),
                "source_references": payload.source_references,
                "provenance": {
                    "valuation_date": provenance.valuation_date.isoformat(),
                    "currency_code": provenance.currency_code,
                    "input_snapshot": provenance.input_snapshot,
                    "result_snapshot": provenance.result_snapshot,
                    "input_sha256": provenance.input_sha256,
                    "result_sha256": provenance.result_sha256,
                },
            }
        )
    except CalculationInputError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/ddm/gordon-growth/reproducible")
def reproducible_gordon_growth_ddm(
    payload: ReproducibleGordonDDMRequest,
) -> JSONResponse:
    return _reproducible_ddm_response(
        payload=payload,
        model_name="Gordon Growth DDM",
        calculation_name="ddm_gordon_growth",
        operation=lambda: calculate_gordon_growth_ddm(
            next_dividend_per_share=payload.next_dividend_per_share,
            cost_of_equity=payload.cost_of_equity,
            perpetual_growth_rate=payload.perpetual_growth_rate,
        ),
    )


@router.post("/ddm/multistage/reproducible")
def reproducible_multistage_ddm(
    payload: ReproducibleMultistageDDMRequest,
) -> JSONResponse:
    return _reproducible_ddm_response(
        payload=payload,
        model_name="Multistage DDM",
        calculation_name="ddm_multistage",
        operation=lambda: calculate_multistage_ddm(
            forecast_dividends_per_share=payload.forecast_dividends_per_share,
            cost_of_equity=payload.cost_of_equity,
            terminal_growth_rate=payload.terminal_growth_rate,
        ),
    )


@router.post("/ddm/gordon-growth/sensitivity")
def gordon_growth_ddm_sensitivity(payload: DDMSensitivityRequest) -> JSONResponse:
    return _calculate(
        "ddm_gordon_growth_sensitivity",
        lambda: calculate_gordon_growth_ddm_sensitivity(**payload.model_dump()),
    )


@router.post("/ddm/multistage/sensitivity")
def multistage_ddm_sensitivity(
    payload: MultistageDDMSensitivityRequest,
) -> JSONResponse:
    return _calculate(
        "ddm_multistage_sensitivity",
        lambda: calculate_multistage_ddm_sensitivity(**payload.model_dump()),
    )


@router.post("/dcf/sensitivity")
def dcf_sensitivity(payload: DCFSensitivityRequest) -> JSONResponse:
    return _calculate(
        "dcf_sensitivity",
        lambda: calculate_dcf_sensitivity(**payload.model_dump()),
    )


@router.post("/dcf/scenarios")
def dcf_scenarios(payload: DCFScenariosRequest) -> JSONResponse:
    return _calculate(
        "dcf_scenarios",
        lambda: calculate_dcf_scenarios(
            tuple(
                DCFScenario(
                    name=scenario.name,
                    forecast_free_cash_flows=tuple(scenario.forecast_free_cash_flows),
                    wacc=scenario.wacc,
                    terminal_growth_rate=scenario.terminal_growth_rate,
                    net_debt=scenario.net_debt,
                    diluted_shares=scenario.diluted_shares,
                    other_claims=scenario.other_claims,
                    non_operating_assets=scenario.non_operating_assets,
                )
                for scenario in payload.scenarios
            )
        ),
    )


@router.post("/ddm/gordon-growth/scenarios")
def gordon_growth_ddm_scenarios(
    payload: GordonDDMScenariosRequest,
) -> JSONResponse:
    return _calculate(
        "ddm_gordon_growth_scenarios",
        lambda: calculate_ddm_scenarios(
            tuple(
                GordonDDMScenario(
                    name=scenario.name,
                    next_dividend_per_share=scenario.next_dividend_per_share,
                    cost_of_equity=scenario.cost_of_equity,
                    perpetual_growth_rate=scenario.perpetual_growth_rate,
                )
                for scenario in payload.scenarios
            )
        ),
    )


@router.post("/ddm/multistage/scenarios")
def multistage_ddm_scenarios(
    payload: MultistageDDMScenariosRequest,
) -> JSONResponse:
    return _calculate(
        "ddm_multistage_scenarios",
        lambda: calculate_ddm_scenarios(
            tuple(
                MultistageDDMScenario(
                    name=scenario.name,
                    forecast_dividends_per_share=tuple(
                        scenario.forecast_dividends_per_share
                    ),
                    cost_of_equity=scenario.cost_of_equity,
                    terminal_growth_rate=scenario.terminal_growth_rate,
                )
                for scenario in payload.scenarios
            )
        ),
    )


@router.post("/fixed-income/bond-price")
def bond_price(payload: BondPriceRequest) -> JSONResponse:
    def operation() -> Any:
        values = payload.model_dump(exclude={"cash_flows"})
        values["cash_flows"] = _cash_flows(payload.cash_flows)
        return calculate_bond_price(**values)

    return _calculate("bond_price", operation)


@router.post("/fixed-income/ytm")
def yield_to_maturity(payload: YTMRequest) -> JSONResponse:
    def operation() -> Any:
        values = payload.model_dump(exclude={"cash_flows"})
        values["cash_flows"] = _cash_flows(payload.cash_flows)
        return solve_yield_to_maturity(**values)

    return _calculate("yield_to_maturity", operation)


@router.post("/fixed-income/risk-measures")
def bond_risk_measures(payload: BondRiskRequest) -> JSONResponse:
    def operation() -> Any:
        values = payload.model_dump(exclude={"cash_flows"})
        values["cash_flows"] = _cash_flows(payload.cash_flows)
        return calculate_bond_risk_measures(**values)

    return _calculate("bond_risk_measures", operation)


@router.post("/recommendation")
def buy_hold_sell_recommendation(
    payload: BuyHoldSellRecommendationRequest,
) -> JSONResponse:
    """Score dated, sourced TEI calculation outputs without fetching market data."""
    if payload.as_of.tzinfo is not None and payload.as_of > (
        datetime.now(timezone.utc) + timedelta(minutes=5)
    ):
        raise HTTPException(status_code=422, detail="as_of cannot be in the future.")
    return _calculate(
        "buy_hold_sell_recommendation",
        lambda: calculate_recommendation(RecommendationInput(**payload.model_dump())),
    )


@router.post("/portfolio/stress")
def portfolio_stress(payload: PortfolioStressRequest) -> JSONResponse:
    return _calculate("portfolio_stress", lambda: calculate_portfolio_stress(**payload.model_dump()))

