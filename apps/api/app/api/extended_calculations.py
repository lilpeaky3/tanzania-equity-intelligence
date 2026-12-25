"""Additional versioned HTTP endpoints for existing TEI calculation domains.

This router exposes existing deterministic domain functions. It does not
duplicate formulas, retrieve market data, infer assumptions, or persist inputs.
"""
from datetime import date
from decimal import Decimal

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field

from app.api.calculations import _calculate
from app.domains.earnings_quality import (
    EarningsQualityPeriod,
    analyze_earnings_quality,
    compare_earnings_quality_periods,
)
from app.domains.fixed_income.bond_pricing import BondCashFlow
from app.domains.fixed_income.credit_spread_risk import (
    CreditSpreadScenario,
    calculate_credit_spread_risk,
)
from app.domains.fixed_income.day_count import DayCountConvention
from app.domains.fixed_income.treasury_securities import (
    PriceType,
    analyze_treasury_bill,
    analyze_treasury_bond,
)
from app.domains.market_data.fx_translation import FXQuote, translate_currency
from app.domains.quantitative_finance.academic_statistics import (
    calculate_descriptive_statistics,
    calculate_pearson_correlation,
    calculate_simple_linear_regression,
)
from app.domains.quantitative_finance.benchmark_performance import (
    calculate_benchmark_performance,
)
from app.domains.quantitative_finance.equity_liquidity import (
    LiquidityObservation,
    calculate_equity_liquidity,
)
from app.domains.quantitative_finance.money_weighted_returns import (
    DatedCashFlow,
    calculate_money_weighted_return,
)
from app.domains.quantitative_finance.capital_budgeting import (
    calculate_discounted_payback_period,
    calculate_mirr,
    calculate_npv,
    calculate_payback_period,
)
from app.domains.quantitative_finance.portfolio_analytics import (
    annualize_risk_statistics,
    calculate_covariance_analysis,
    calculate_portfolio_risk,
    calculate_return_statistics,
)
from app.domains.quantitative_finance.portfolio_covariance import (
    covariance_matrix_from_values,
)
from app.domains.quantitative_finance.portfolio_optimization import (
    calculate_efficient_frontier,
)
from app.domains.quantitative_finance.trading_comparables import (
    calculate_asset_based_valuation,
    calculate_implied_share_price,
    calculate_peer_median_multiple,
    calculate_trading_multiples,
)
from app.domains.financial_statement_analysis import (
    FinancialStatementPeriod,
    analyze_financial_statements,
    compare_financial_statement_periods,
)

router = APIRouter(prefix="/api/v1/calculations", tags=["extended-calculations"])


class StrictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CashFlowsRequest(StrictRequest):
    cash_flows: list[Decimal] = Field(min_length=2, max_length=500)


class NPVRequest(CashFlowsRequest):
    discount_rate: Decimal


class MIRRRequest(CashFlowsRequest):
    finance_rate: Decimal
    reinvestment_rate: Decimal


class DiscountedPaybackRequest(CashFlowsRequest):
    discount_rate: Decimal


class DescriptiveStatisticsRequest(StrictRequest):
    observations: list[Decimal] = Field(min_length=1, max_length=10000)


class PairedStatisticsRequest(StrictRequest):
    x_observations: list[Decimal] = Field(min_length=2, max_length=10000)
    y_observations: list[Decimal] = Field(min_length=2, max_length=10000)


class TradingMultiplesRequest(StrictRequest):
    share_price: Decimal
    diluted_shares: Decimal
    net_debt: Decimal
    revenue: Decimal
    ebitda: Decimal
    net_income: Decimal
    book_equity: Decimal


class PeerMultipleRequest(StrictRequest):
    peer_multiples: list[Decimal | None] = Field(min_length=1, max_length=500)


class ImpliedSharePriceRequest(StrictRequest):
    selected_multiple: Decimal
    target_financial_metric: Decimal
    diluted_shares: Decimal


class AssetBasedValuationRequest(StrictRequest):
    total_assets: Decimal
    total_liabilities: Decimal
    preferred_claims: Decimal = Decimal("0")
    non_controlling_interest: Decimal = Decimal("0")
    diluted_shares: Decimal


class EquityLiquidityObservationRequest(StrictRequest):
    session_date: date
    simple_return: Decimal
    traded_value: Decimal
    traded_volume: Decimal


class EquityLiquidityRequest(StrictRequest):
    observations: list[EquityLiquidityObservationRequest] = Field(
        min_length=1, max_length=10000
    )
    shares_outstanding: Decimal | None = None


class DatedPortfolioCashFlowRequest(StrictRequest):
    flow_date: date
    amount: Decimal


class PortfolioXirrRequest(StrictRequest):
    cash_flows: list[DatedPortfolioCashFlowRequest] = Field(
        min_length=2, max_length=500
    )


class FXTranslationRequest(StrictRequest):
    amount: Decimal
    from_currency: str = Field(min_length=3, max_length=3)
    to_currency: str = Field(min_length=3, max_length=3)
    base_currency: str = Field(min_length=3, max_length=3)
    quote_currency: str = Field(min_length=3, max_length=3)
    rate: Decimal
    as_of_date: date
    source_reference: str = Field(min_length=1, max_length=2048)


class FinancialStatementPeriodRequest(StrictRequest):
    period_start: date
    period_end: date
    duration_months: int = Field(ge=1, le=24)
    currency: str = Field(min_length=3, max_length=3)
    statements: dict[str, dict[str, Decimal | None]] = Field(min_length=1)
    source_reference: str = Field(min_length=1, max_length=2048)


class FinancialStatementComparisonRequest(StrictRequest):
    prior: FinancialStatementPeriodRequest
    current: FinancialStatementPeriodRequest


class EarningsQualityPeriodRequest(StrictRequest):
    period_start: date
    period_end: date
    duration_months: int = Field(ge=1, le=24)
    currency: str = Field(min_length=3, max_length=3)
    source_reference: str = Field(min_length=1, max_length=2048)
    revenue: Decimal
    net_income: Decimal
    operating_cash_flow: Decimal
    opening_total_assets: Decimal
    closing_total_assets: Decimal
    trade_receivables: Decimal | None = None
    inventory: Decimal | None = None


class EarningsQualityComparisonRequest(StrictRequest):
    prior: EarningsQualityPeriodRequest
    current: EarningsQualityPeriodRequest


class PortfolioReturnStatisticsRequest(StrictRequest):
    returns: list[Decimal] = Field(min_length=2, max_length=10000)
    target_return: Decimal = Decimal("0")


class PortfolioCovarianceRequest(StrictRequest):
    asset_returns: list[list[Decimal]] = Field(min_length=1, max_length=100)
    

class PortfolioEfficientFrontierRequest(StrictRequest):
    asset_ids: list[str] = Field(min_length=2, max_length=100)
    asset_returns: list[list[Decimal]] = Field(min_length=2, max_length=100)
    target_returns: list[Decimal] = Field(min_length=1, max_length=100)


class PortfolioRiskRequest(PortfolioCovarianceRequest):
    weights: list[Decimal] = Field(min_length=1, max_length=100)
    allow_short_selling: bool = False


class AnnualizedRiskRequest(StrictRequest):
    arithmetic_mean: Decimal
    standard_deviation: Decimal
    periods_per_year: int = Field(ge=1, le=366)


class BenchmarkPerformanceRequest(StrictRequest):
    asset_returns: list[Decimal] = Field(min_length=2, max_length=10000)
    benchmark_returns: list[Decimal] = Field(min_length=2, max_length=10000)
    risk_free_rate_per_period: Decimal
    periods_per_year: int = Field(ge=1, le=366)


class BondCashFlowRequest(StrictRequest):
    payment_date: date
    amount: Decimal


class TreasuryBondRequest(StrictRequest):
    settlement_date: date
    maturity_date: date
    annual_coupon_rate: Decimal
    face_value: Decimal
    price_per_100: Decimal
    price_type: PriceType = PriceType.DIRTY
    coupon_day: int | None = Field(default=None, ge=1, le=31)
    payments_per_year: int = Field(default=2, ge=1, le=4)


class TreasuryBillRequest(StrictRequest):
    face_value: Decimal
    price_per_100: Decimal
    days_to_maturity: int = Field(ge=1, le=366)
    withholding_tax_rate: Decimal = Decimal("0.10")


class CreditSpreadScenarioRequest(StrictRequest):
    name: str = Field(min_length=1, max_length=128)
    spread_change: Decimal


class CreditSpreadRiskRequest(StrictRequest):
    settlement_date: date
    cash_flows: list[BondCashFlowRequest] = Field(min_length=1, max_length=500)
    reference_yield: Decimal
    credit_spread: Decimal
    convention: DayCountConvention
    scenarios: list[CreditSpreadScenarioRequest] = Field(default_factory=list, max_length=100)


def _statement_period(payload: FinancialStatementPeriodRequest) -> FinancialStatementPeriod:
    return FinancialStatementPeriod(**payload.model_dump())


def _earnings_period(payload: EarningsQualityPeriodRequest) -> EarningsQualityPeriod:
    return EarningsQualityPeriod(**payload.model_dump())


@router.post("/capital-budgeting/npv")
def net_present_value(payload: NPVRequest):
    return _calculate("net_present_value", lambda: calculate_npv(
        payload.cash_flows, discount_rate=payload.discount_rate
    ))


@router.post("/capital-budgeting/mirr")
def modified_internal_rate_of_return(payload: MIRRRequest):
    return _calculate("modified_internal_rate_of_return", lambda: calculate_mirr(
        payload.cash_flows,
        finance_rate=payload.finance_rate,
        reinvestment_rate=payload.reinvestment_rate,
    ))


@router.post("/capital-budgeting/payback")
def simple_payback(payload: CashFlowsRequest):
    return _calculate("simple_payback", lambda: calculate_payback_period(payload.cash_flows))


@router.post("/capital-budgeting/discounted-payback")
def discounted_payback(payload: DiscountedPaybackRequest):
    return _calculate("discounted_payback", lambda: calculate_discounted_payback_period(
        payload.cash_flows, discount_rate=payload.discount_rate
    ))


@router.post("/academic/descriptive-statistics")
def descriptive_statistics(payload: DescriptiveStatisticsRequest):
    return _calculate("descriptive_statistics", lambda: calculate_descriptive_statistics(
        payload.observations
    ))


@router.post("/academic/correlation")
def pearson_correlation(payload: PairedStatisticsRequest):
    return _calculate("pearson_correlation", lambda: calculate_pearson_correlation(
        payload.x_observations, payload.y_observations
    ))


@router.post("/academic/regression")
def simple_linear_regression(payload: PairedStatisticsRequest):
    return _calculate("simple_linear_regression", lambda: calculate_simple_linear_regression(
        payload.x_observations, payload.y_observations
    ))


@router.post("/equity/trading-multiples")
def trading_multiples(payload: TradingMultiplesRequest):
    return _calculate("trading_multiples", lambda: calculate_trading_multiples(
        **payload.model_dump()
    ))


@router.post("/equity/peer-multiple")
def peer_multiple(payload: PeerMultipleRequest):
    return _calculate("peer_multiple_summary", lambda: calculate_peer_median_multiple(
        payload.peer_multiples
    ))


@router.post("/equity/implied-share-price")
def implied_share_price(payload: ImpliedSharePriceRequest):
    return _calculate("implied_share_price", lambda: calculate_implied_share_price(
        **payload.model_dump()
    ))


@router.post("/equity/asset-based")
def asset_based_valuation(payload: AssetBasedValuationRequest):
    return _calculate(
        "asset_based_valuation",
        lambda: calculate_asset_based_valuation(**payload.model_dump()),
    )


@router.post("/equity/liquidity")
def equity_liquidity(payload: EquityLiquidityRequest):
    return _calculate(
        "equity_liquidity",
        lambda: calculate_equity_liquidity(
            observations=tuple(
                LiquidityObservation(**item.model_dump())
                for item in payload.observations
            ),
            shares_outstanding=payload.shares_outstanding,
        ),
    )


@router.post("/fx/translate")
def fx_translate(payload: FXTranslationRequest):
    def operation():
        values = payload.model_dump()
        amount = values.pop("amount")
        from_currency = values.pop("from_currency")
        to_currency = values.pop("to_currency")
        quote = FXQuote(**values)
        return translate_currency(
            amount=amount,
            from_currency=from_currency,
            to_currency=to_currency,
            quote=quote,
        )
    return _calculate("fx_translation", operation)


@router.post("/financial-statements/analyze")
def financial_statement_analysis(payload: FinancialStatementPeriodRequest):
    return _calculate("financial_statement_analysis", lambda: analyze_financial_statements(
        _statement_period(payload)
    ))


@router.post("/financial-statements/compare")
def financial_statement_comparison(payload: FinancialStatementComparisonRequest):
    return _calculate("financial_statement_comparison", lambda: compare_financial_statement_periods(
        prior=_statement_period(payload.prior),
        current=_statement_period(payload.current),
    ))


@router.post("/earnings-quality/analyze")
def earnings_quality_analysis(payload: EarningsQualityPeriodRequest):
    return _calculate("earnings_quality", lambda: analyze_earnings_quality(
        _earnings_period(payload)
    ))


@router.post("/earnings-quality/compare")
def earnings_quality_comparison(payload: EarningsQualityComparisonRequest):
    return _calculate("earnings_quality_comparison", lambda: compare_earnings_quality_periods(
        prior=_earnings_period(payload.prior),
        current=_earnings_period(payload.current),
    ))


@router.post("/portfolio/return-statistics")
def portfolio_return_statistics(payload: PortfolioReturnStatisticsRequest):
    return _calculate("portfolio_return_statistics", lambda: calculate_return_statistics(
        payload.returns, target_return=payload.target_return
    ))


@router.post("/portfolio/xirr")
def portfolio_xirr(payload: PortfolioXirrRequest):
    return _calculate(
        "portfolio_money_weighted_return",
        lambda: calculate_money_weighted_return(
            tuple(DatedCashFlow(**item.model_dump()) for item in payload.cash_flows)
        ),
    )


@router.post("/portfolio/covariance")
def portfolio_covariance(payload: PortfolioCovarianceRequest):
    return _calculate("portfolio_covariance", lambda: calculate_covariance_analysis(
        payload.asset_returns
    ))


@router.post("/portfolio/efficient-frontier")
def portfolio_efficient_frontier(payload: PortfolioEfficientFrontierRequest):
    def operation():
        covariance = calculate_covariance_analysis(payload.asset_returns)
        covariance_matrix = covariance_matrix_from_values(
            payload.asset_ids, covariance.covariance_matrix
        )
        expected_returns = dict(
            zip(payload.asset_ids, covariance.asset_means, strict=True)
        )
        return calculate_efficient_frontier(
            expected_returns=expected_returns,
            covariance_matrix=covariance_matrix,
            target_returns=payload.target_returns,
        )

    return _calculate("portfolio_efficient_frontier", operation)


@router.post("/portfolio/risk")
def portfolio_risk(payload: PortfolioRiskRequest):
    return _calculate("portfolio_risk", lambda: calculate_portfolio_risk(
        asset_returns=payload.asset_returns,
        weights=payload.weights,
        allow_short_selling=payload.allow_short_selling,
    ))


@router.post("/portfolio/annualize")
def portfolio_annualize(payload: AnnualizedRiskRequest):
    return _calculate("annualized_risk_statistics", lambda: annualize_risk_statistics(
        **payload.model_dump()
    ))


@router.post("/benchmark/performance")
def benchmark_performance(payload: BenchmarkPerformanceRequest):
    return _calculate("benchmark_performance", lambda: calculate_benchmark_performance(
        **payload.model_dump()
    ))


@router.post("/fixed-income/credit-spread-risk")
def credit_spread_risk(payload: CreditSpreadRiskRequest):
    def operation():
        return calculate_credit_spread_risk(
            settlement_date=payload.settlement_date,
            cash_flows=tuple(
                BondCashFlow(payment_date=item.payment_date, amount=item.amount)
                for item in payload.cash_flows
            ),
            reference_yield=payload.reference_yield,
            credit_spread=payload.credit_spread,
            convention=payload.convention,
            scenarios=tuple(
                CreditSpreadScenario(name=item.name, spread_change=item.spread_change)
                for item in payload.scenarios
            ),
        )
    return _calculate("credit_spread_risk", operation)



@router.post("/fixed-income/treasury-bond")
def treasury_bond(payload: TreasuryBondRequest):
    return _calculate(
        "treasury_bond", lambda: analyze_treasury_bond(**payload.model_dump())
    )


@router.post("/fixed-income/treasury-bill")
def treasury_bill(payload: TreasuryBillRequest):
    return _calculate(
        "treasury_bill", lambda: analyze_treasury_bill(**payload.model_dump())
    )
