"""Fixed-income calculation domain for TEI."""

from .bond_pricing import (
    BondCashFlow,
    BondPriceResult,
    DiscountedCashFlow,
    YieldToMaturityResult,
    calculate_bond_price,
    solve_yield_to_maturity,
)
from .credit_spread_risk import (
    CreditSpreadRiskResult,
    CreditSpreadScenario,
    CreditSpreadScenarioResult,
    calculate_credit_spread_risk,
)
from .day_count import (
    AccruedInterestResult,
    DayCountConvention,
    DirtyPriceResult,
    calculate_accrued_interest,
    calculate_dirty_price,
    year_fraction,
)
from .risk_measures import BondRiskMeasuresResult, calculate_bond_risk_measures
from .treasury_securities import (
    PriceType,
    ScheduledPayment,
    TreasuryBillResult,
    TreasuryBondResult,
    analyze_treasury_bill,
    analyze_treasury_bond,
)

__all__ = [
    "AccruedInterestResult",
    "BondCashFlow",
    "BondPriceResult",
    "BondRiskMeasuresResult",
    "CreditSpreadRiskResult",
    "CreditSpreadScenario",
    "CreditSpreadScenarioResult",
    "DayCountConvention",
    "DiscountedCashFlow",
    "DirtyPriceResult",
    "PriceType",
    "ScheduledPayment",
    "TreasuryBillResult",
    "TreasuryBondResult",
    "analyze_treasury_bill",
    "analyze_treasury_bond",
    "YieldToMaturityResult",
    "calculate_accrued_interest",
    "calculate_bond_price",
    "calculate_bond_risk_measures",
    "calculate_credit_spread_risk",
    "calculate_dirty_price",
    "solve_yield_to_maturity",
    "year_fraction",
]
