from datetime import date
from decimal import Decimal

import pytest

from app.domains.financial_statement_analysis import (
    BALANCE_SHEET,
    CASH_FLOW_STATEMENT,
    INCOME_STATEMENT,
    FinancialStatementPeriod,
    analyze_financial_statements,
    compare_financial_statement_periods,
)
from app.domains.quantitative_finance.cost_of_capital import CalculationInputError

D = Decimal


def period(year: int, *, revenue: str = "1000", assets: str = "800",
           liabilities: str = "500", equity: str = "300",
           duration: int = 12, currency: str = "TZS") -> FinancialStatementPeriod:
    return FinancialStatementPeriod(
        period_start=date(year, 1, 1),
        period_end=date(year, 12, 31),
        duration_months=duration,
        currency=currency,
        source_reference=f"issuer-report-{year}",
        statements={
            INCOME_STATEMENT: {"revenue": D(revenue), "cost_of_sales": D("-600"), "net_profit": D("120")},
            BALANCE_SHEET: {"total_assets": D(assets), "total_liabilities": D(liabilities), "total_equity": D(equity)},
            CASH_FLOW_STATEMENT: {"revenue": D(revenue), "operating_cash_flow": D("150")},
        },
    )


def test_common_size_uses_statement_specific_bases_and_keeps_negative_values() -> None:
    result = analyze_financial_statements(period(2025))
    lines = {(x.statement_type, x.line_item): x for x in result.common_size}
    assert lines[(INCOME_STATEMENT, "cost_of_sales")].proportion == D("-0.6")
    assert lines[(BALANCE_SHEET, "total_equity")].proportion == D("0.375")
    assert lines[(CASH_FLOW_STATEMENT, "operating_cash_flow")].proportion == D("0.15")


def test_zero_or_missing_base_produces_none_not_zero() -> None:
    p = FinancialStatementPeriod(
        period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
        duration_months=12, currency="TZS", source_reference="report",
        statements={INCOME_STATEMENT: {"revenue": D("0"), "net_profit": D("10")}},
    )
    result = analyze_financial_statements(p)
    assert all(line.proportion is None for line in result.common_size)


def test_accounting_equation_check_detects_balanced_and_unbalanced_statements() -> None:
    assert analyze_financial_statements(period(2025)).accounting_equation.balances
    unbalanced = period(2025, equity="290")
    check = analyze_financial_statements(unbalanced).accounting_equation
    assert check is not None
    assert not check.balances
    assert check.difference == D("10")


def test_horizontal_analysis_calculates_growth_and_absolute_change() -> None:
    result = compare_financial_statement_periods(
        prior=period(2024, revenue="800"),
        current=period(2025, revenue="1000"),
    )
    revenue = next(x for x in result.lines if x.statement_type == INCOME_STATEMENT and x.line_item == "revenue")
    assert revenue.absolute_change == D("200")
    assert revenue.percentage_change == D("0.25")


def test_horizontal_analysis_does_not_invent_growth_for_zero_or_missing_prior() -> None:
    prior = FinancialStatementPeriod(
        period_start=date(2024, 1, 1), period_end=date(2024, 12, 31),
        duration_months=12, currency="TZS", source_reference="prior",
        statements={INCOME_STATEMENT: {"revenue": D("0"), "other_income": None}},
    )
    current = FinancialStatementPeriod(
        period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
        duration_months=12, currency="TZS", source_reference="current",
        statements={INCOME_STATEMENT: {"revenue": D("100"), "other_income": D("50")}},
    )
    result = compare_financial_statement_periods(prior=prior, current=current)
    revenue = next(x for x in result.lines if x.line_item == "revenue")
    other = next(x for x in result.lines if x.line_item == "other_income")
    assert revenue.absolute_change == D("100")
    assert revenue.percentage_change is None
    assert other.absolute_change is None
    assert other.percentage_change is None


@pytest.mark.parametrize(
    "prior,current,message",
    [
        (period(2024, currency="USD"), period(2025), "same currency"),
        (period(2024, duration=12), period(2025, duration=6), "matching duration"),
        (period(2025), period(2024), "before current"),
    ],
)
def test_comparison_rejects_non_comparable_periods(prior, current, message) -> None:
    with pytest.raises(CalculationInputError, match=message):
        compare_financial_statement_periods(prior=prior, current=current)


def test_period_rejects_invalid_currency_and_non_finite_values() -> None:
    with pytest.raises(CalculationInputError, match="currency"):
        FinancialStatementPeriod(
            period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
            duration_months=12, currency="tsh", source_reference="report",
            statements={INCOME_STATEMENT: {"revenue": D("100")}},
        )
    with pytest.raises(CalculationInputError):
        FinancialStatementPeriod(
            period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
            duration_months=12, currency="TZS", source_reference="report",
            statements={INCOME_STATEMENT: {"revenue": D("NaN")}},
        )


def test_input_mappings_are_copied_to_prevent_post_creation_mutation() -> None:
    items = {"revenue": D("100")}
    statements = {INCOME_STATEMENT: items}
    p = FinancialStatementPeriod(
        period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
        duration_months=12, currency="TZS", source_reference="report",
        statements=statements,
    )
    items["revenue"] = D("999")
    assert analyze_financial_statements(p).common_size[0].reported_value == D("100")


def test_cash_flow_common_size_uses_income_statement_revenue_when_cash_flow_revenue_missing() -> None:
    p = FinancialStatementPeriod(
        period_start=date(2025, 1, 1), period_end=date(2025, 12, 31),
        duration_months=12, currency="TZS", source_reference="issuer-report-2025",
        statements={
            INCOME_STATEMENT: {"revenue": D("1000")},
            CASH_FLOW_STATEMENT: {"operating_cash_flow": D("250")},
        },
    )
    result = analyze_financial_statements(p)
    line = next(x for x in result.common_size if x.statement_type == CASH_FLOW_STATEMENT)
    assert line.base_value == D("1000")
    assert line.proportion == D("0.25")
