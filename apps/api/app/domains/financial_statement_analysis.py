"""Reproducible common-size and horizontal financial statement analysis.

Inputs are explicitly reported line items. This module does not ingest,
normalise, infer, or fabricate issuer data. Growth is only compared across
periods with matching currency and duration.
"""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from types import MappingProxyType
from typing import Mapping

from app.domains.quantitative_finance.cost_of_capital import (
    CalculationInputError,
    _finite_decimal,
)

METHOD_VERSION = "1.0.0"
INCOME_STATEMENT = "income_statement"
BALANCE_SHEET = "balance_sheet"
CASH_FLOW_STATEMENT = "cash_flow_statement"
STATEMENT_TYPES = (INCOME_STATEMENT, BALANCE_SHEET, CASH_FLOW_STATEMENT)


@dataclass(frozen=True, slots=True)
class FinancialStatementPeriod:
    """One issuer reporting period with explicit, currency-consistent inputs."""

    period_start: date
    period_end: date
    duration_months: int
    currency: str
    statements: Mapping[str, Mapping[str, Decimal | None]]
    source_reference: str

    def __post_init__(self) -> None:
        if self.period_start > self.period_end:
            raise CalculationInputError("period_start must not be after period_end.")
        if not isinstance(self.duration_months, int) or isinstance(self.duration_months, bool) or not 1 <= self.duration_months <= 24:
            raise CalculationInputError("duration_months must be an integer from 1 to 24.")
        if not isinstance(self.currency, str) or len(self.currency) != 3 or not self.currency.isalpha() or self.currency.upper() != self.currency:
            raise CalculationInputError("currency must be a three-letter uppercase currency code.")
        if not isinstance(self.source_reference, str) or not self.source_reference.strip():
            raise CalculationInputError("source_reference must be non-empty.")
        if not isinstance(self.statements, Mapping) or not self.statements:
            raise CalculationInputError("At least one financial statement is required.")
        unknown = set(self.statements) - set(STATEMENT_TYPES)
        if unknown:
            raise CalculationInputError(f"Unsupported statement types: {sorted(unknown)}.")
        copied: dict[str, Mapping[str, Decimal | None]] = {}
        for statement_type, items in self.statements.items():
            if not isinstance(items, Mapping) or not items:
                raise CalculationInputError(f"{statement_type} must contain line items.")
            clean: dict[str, Decimal | None] = {}
            for name, value in items.items():
                if not isinstance(name, str) or not name.strip():
                    raise CalculationInputError("Line item names must be non-empty strings.")
                if value is not None:
                    clean[name] = _finite_decimal(f"{statement_type}.{name}", value)
                else:
                    clean[name] = None
            copied[statement_type] = MappingProxyType(clean)
        object.__setattr__(self, "statements", MappingProxyType(copied))


@dataclass(frozen=True, slots=True)
class CommonSizeLine:
    statement_type: str
    line_item: str
    reported_value: Decimal | None
    base_item: str
    base_value: Decimal | None
    proportion: Decimal | None


@dataclass(frozen=True, slots=True)
class HorizontalAnalysisLine:
    statement_type: str
    line_item: str
    prior_value: Decimal | None
    current_value: Decimal | None
    absolute_change: Decimal | None
    percentage_change: Decimal | None


@dataclass(frozen=True, slots=True)
class AccountingEquationCheck:
    assets: Decimal
    liabilities: Decimal
    equity: Decimal
    liabilities_plus_equity: Decimal
    difference: Decimal
    balances: bool


@dataclass(frozen=True, slots=True)
class FinancialStatementAnalysis:
    period_start: date
    period_end: date
    currency: str
    source_reference: str
    common_size: tuple[CommonSizeLine, ...]
    accounting_equation: AccountingEquationCheck | None
    method_version: str = METHOD_VERSION


@dataclass(frozen=True, slots=True)
class FinancialStatementComparison:
    prior_period_end: date
    current_period_end: date
    currency: str
    lines: tuple[HorizontalAnalysisLine, ...]
    method_version: str = METHOD_VERSION


_COMMON_SIZE_BASES = {
    INCOME_STATEMENT: "revenue",
    BALANCE_SHEET: "total_assets",
    CASH_FLOW_STATEMENT: "revenue",
}


def analyze_financial_statements(
    period: FinancialStatementPeriod,
) -> FinancialStatementAnalysis:
    """Calculate common-size percentages and, when possible, the balance-sheet equation.

    Proportions are decimal fractions (0.25 means 25%). A missing item or
    zero base yields None rather than an invented zero or division error.
    """
    if not isinstance(period, FinancialStatementPeriod):
        raise CalculationInputError("period must be a FinancialStatementPeriod.")
    common_size: list[CommonSizeLine] = []
    for statement_type in STATEMENT_TYPES:
        items = period.statements.get(statement_type)
        if items is None:
            continue
        base_item = _COMMON_SIZE_BASES[statement_type]
        base_value = items.get(base_item)
        if base_value is None and statement_type == CASH_FLOW_STATEMENT:
            base_value = period.statements.get(INCOME_STATEMENT, {}).get(base_item)
        for line_item, value in items.items():
            proportion = None
            if value is not None and base_value is not None and base_value != 0:
                proportion = value / base_value
            common_size.append(CommonSizeLine(
                statement_type=statement_type,
                line_item=line_item,
                reported_value=value,
                base_item=base_item,
                base_value=base_value,
                proportion=proportion,
            ))
    equation = _accounting_equation(period.statements.get(BALANCE_SHEET))
    return FinancialStatementAnalysis(
        period_start=period.period_start,
        period_end=period.period_end,
        currency=period.currency,
        source_reference=period.source_reference.strip(),
        common_size=tuple(common_size),
        accounting_equation=equation,
    )


def compare_financial_statement_periods(
    *,
    prior: FinancialStatementPeriod,
    current: FinancialStatementPeriod,
) -> FinancialStatementComparison:
    """Calculate absolute and percentage changes for comparable periods only."""
    if not isinstance(prior, FinancialStatementPeriod) or not isinstance(current, FinancialStatementPeriod):
        raise CalculationInputError("prior and current must be FinancialStatementPeriod values.")
    if prior.period_end >= current.period_end:
        raise CalculationInputError("prior period must end before current period.")
    if prior.currency != current.currency:
        raise CalculationInputError("Periods must use the same currency.")
    if prior.duration_months != current.duration_months:
        raise CalculationInputError("Periods must have matching duration_months.")
    lines: list[HorizontalAnalysisLine] = []
    for statement_type in STATEMENT_TYPES:
        prior_items = prior.statements.get(statement_type, {})
        current_items = current.statements.get(statement_type, {})
        for item in sorted(set(prior_items) | set(current_items)):
            old = prior_items.get(item)
            new = current_items.get(item)
            absolute = percentage = None
            if old is not None and new is not None:
                absolute = new - old
                if old != 0:
                    percentage = absolute / abs(old)
            lines.append(HorizontalAnalysisLine(
                statement_type=statement_type,
                line_item=item,
                prior_value=old,
                current_value=new,
                absolute_change=absolute,
                percentage_change=percentage,
            ))
    return FinancialStatementComparison(
        prior_period_end=prior.period_end,
        current_period_end=current.period_end,
        currency=current.currency,
        lines=tuple(lines),
    )


def _accounting_equation(
    items: Mapping[str, Decimal | None] | None,
) -> AccountingEquationCheck | None:
    if items is None:
        return None
    assets = items.get("total_assets")
    liabilities = items.get("total_liabilities")
    equity = items.get("total_equity")
    if assets is None or liabilities is None or equity is None:
        return None
    combined = liabilities + equity
    difference = assets - combined
    return AccountingEquationCheck(
        assets=assets,
        liabilities=liabilities,
        equity=equity,
        liabilities_plus_equity=combined,
        difference=difference,
        balances=difference == 0,
    )
