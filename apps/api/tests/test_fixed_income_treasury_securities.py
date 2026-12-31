from datetime import date, datetime
from decimal import Decimal

import pytest

from app.domains.fixed_income.treasury_securities import (
    PriceType,
    analyze_treasury_bill,
    analyze_treasury_bond,
)
from app.domains.quantitative_finance.cost_of_capital import CalculationInputError

D = Decimal


def bond(**overrides):
    values = {
        "settlement_date": date(2025, 1, 1),
        "maturity_date": date(2027, 1, 1),
        "annual_coupon_rate": D("0.10"),
        "face_value": D("1000000"),
        "price_per_100": D("100"),
    }
    values.update(overrides)
    return analyze_treasury_bond(**values)


def test_treasury_bond_builds_semiannual_schedule_and_redeems_principal():
    result = bond()

    assert result.previous_coupon_date == date(2025, 1, 1)
    assert result.next_coupon_date == date(2025, 7, 1)
    assert result.remaining_coupon_count == 4
    assert result.coupon_per_payment == D("50000")
    assert result.total_remaining_coupons == D("200000")
    assert result.accrued_days == 0
    assert result.accrued_interest_per_100 == 0
    assert [flow.payment_date for flow in result.cash_flows] == [
        date(2025, 7, 1),
        date(2026, 1, 1),
        date(2026, 7, 1),
        date(2027, 1, 1),
    ]
    assert result.cash_flows[-1].amount == D("1050000")
    assert result.purchase_cost == D("1000000")
    assert abs(result.nominal_yield - D("0.10")) < D("1e-20")
    assert abs(result.effective_annual_yield - D("0.1025")) < D("1e-20")


def test_clean_price_is_converted_to_dirty_using_actual_365_accrual():
    result = bond(
        settlement_date=date(2025, 4, 1),
        price_per_100=D("98"),
        price_type=PriceType.CLEAN,
    )
    expected_accrued = D("100") * D("0.10") * D("90") / D("365")

    assert result.accrued_days == 90
    assert result.accrued_interest_per_100 == expected_accrued
    assert result.clean_price_per_100 == D("98")
    assert result.dirty_price_per_100 == D("98") + expected_accrued
    assert result.purchase_cost == D("1000000") * result.dirty_price_per_100 / D("100")


def test_dirty_price_is_converted_to_clean_price():
    result = bond(
        settlement_date=date(2025, 4, 1),
        price_per_100=D("100"),
        price_type=PriceType.DIRTY,
    )
    assert result.dirty_price_per_100 == D("100")
    assert result.clean_price_per_100 == D("100") - result.accrued_interest_per_100


def test_coupon_day_is_clamped_to_month_end():
    result = bond(
        settlement_date=date(2027, 3, 1),
        maturity_date=date(2028, 8, 31),
        coupon_day=31,
    )
    assert result.previous_coupon_date == date(2027, 2, 28)
    assert result.next_coupon_date == date(2027, 8, 31)


def test_treasury_bill_calculates_cost_gain_tax_and_annual_yields():
    result = analyze_treasury_bill(
        face_value=D("1000000"),
        price_per_100=D("95"),
        days_to_maturity=182,
    )

    assert result.purchase_cost == D("950000")
    assert result.gross_gain == D("50000")
    assert result.withholding_tax == D("5000")
    assert result.net_gain == D("45000")
    assert result.gross_annual_yield == D("50000") / D("950000") * D("365") / D("182")
    assert result.net_annual_yield == D("45000") / D("950000") * D("365") / D("182")


def test_treasury_bill_supports_custom_withholding_tax_rate():
    result = analyze_treasury_bill(
        face_value=D("1000"),
        price_per_100=D("90"),
        days_to_maturity=91,
        withholding_tax_rate=D("0.05"),
    )
    assert result.withholding_tax == D("5")
    assert result.net_gain == D("95")


@pytest.mark.parametrize(
    "kwargs",
    [
        {"settlement_date": datetime(2025, 1, 1)},
        {"maturity_date": date(2024, 12, 31)},
        {"annual_coupon_rate": D("-0.01")},
        {"annual_coupon_rate": D("1")},
        {"face_value": D("0")},
        {"price_per_100": D("0")},
        {"price_type": "clean"},
        {"payments_per_year": 3},
        {"payments_per_year": True},
        {"coupon_day": 0},
        {"coupon_day": True},
    ],
)
def test_treasury_bond_rejects_invalid_inputs(kwargs):
    with pytest.raises(CalculationInputError):
        bond(**kwargs)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"face_value": D("0")},
        {"price_per_100": D("0")},
        {"price_per_100": D("100.01")},
        {"days_to_maturity": 0},
        {"days_to_maturity": 367},
        {"days_to_maturity": True},
        {"withholding_tax_rate": D("-0.01")},
        {"withholding_tax_rate": D("1")},
    ],
)
def test_treasury_bill_rejects_invalid_inputs(kwargs):
    values = {
        "face_value": D("1000"),
        "price_per_100": D("95"),
        "days_to_maturity": 182,
    }
    values.update(kwargs)
    with pytest.raises(CalculationInputError):
        analyze_treasury_bill(**values)
