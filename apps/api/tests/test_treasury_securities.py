from datetime import date
from decimal import Decimal as D

import pytest

from app.domains.fixed_income.treasury_securities import (
    PriceType,
    analyze_treasury_bill,
    analyze_treasury_bond,
)
from app.domains.quantitative_finance.cost_of_capital import CalculationInputError

NEW_ISSUE = dict(
    settlement_date=date(2026, 10, 16),
    maturity_date=date(2051, 10, 16),
    annual_coupon_rate=D("0.1275"),
    face_value=D("1000000"),
    price_per_100=D("100"),
)
MID_PERIOD = dict(
    settlement_date=date(2026, 9, 30),
    maturity_date=date(2047, 12, 22),
    annual_coupon_rate=D("0.1256"),
    face_value=D("1000000"),
    coupon_day=21,
)


def test_new_25_year_bond_schedule():
    result = analyze_treasury_bond(**NEW_ISSUE)
    assert result.remaining_coupon_count == 50
    assert result.cash_flows[0].payment_date == date(2027, 4, 16)
    assert result.cash_flows[0].amount == D("63750")
    assert result.cash_flows[-1].payment_date == date(2051, 10, 16)
    assert result.cash_flows[-1].amount == D("1063750")
    assert result.total_remaining_coupons == D("3187500")
    assert result.accrued_interest_per_100 == 0


def test_bond_at_par_yields_its_coupon():
    result = analyze_treasury_bond(**NEW_ISSUE)
    assert round(result.nominal_yield, 10) == D("0.1275")
    assert round(result.effective_annual_yield, 8) == D("0.13156406")


def test_accrued_interest_between_coupons():
    result = analyze_treasury_bond(**MID_PERIOD, price_per_100=D("100"))
    assert result.previous_coupon_date == date(2026, 6, 21)
    assert result.next_coupon_date == date(2026, 12, 21)
    assert result.accrued_days == 101
    assert round(result.accrued_interest_per_100, 4) == D("3.4755")
    assert round(result.clean_price_per_100, 4) == D("96.5245")
    assert result.remaining_coupon_count == 43
    assert result.cash_flows[-1].payment_date == date(2047, 12, 22)


def test_clean_and_dirty_prices_agree():
    dirty = analyze_treasury_bond(**MID_PERIOD, price_per_100=D("100"))
    clean = analyze_treasury_bond(
        **MID_PERIOD,
        price_per_100=dirty.clean_price_per_100,
        price_type=PriceType.CLEAN,
    )
    assert round(clean.purchase_cost, 2) == D("1000000.00")


def test_month_end_coupon_moves_to_last_day_of_february():
    result = analyze_treasury_bond(
        settlement_date=date(2026, 9, 30),
        maturity_date=date(2033, 8, 31),
        annual_coupon_rate=D("0.1025"),
        face_value=D("100"),
        price_per_100=D("100"),
    )
    assert result.next_coupon_date == date(2027, 2, 28)


@pytest.mark.parametrize(
    "change",
    [
        {"annual_coupon_rate": D("12.75")},
        {"maturity_date": date(2026, 10, 16)},
        {"payments_per_year": 3},
    ],
)
def test_invalid_bond_inputs_are_rejected(change):
    with pytest.raises(CalculationInputError):
        analyze_treasury_bond(**{**NEW_ISSUE, **change})


def test_treasury_bill_after_tax():
    result = analyze_treasury_bill(
        face_value=D("1000000"), price_per_100=D("94"), days_to_maturity=364
    )
    assert result.purchase_cost == D("940000")
    assert result.gross_gain == D("60000")
    assert result.withholding_tax == D("6000")
    assert result.net_gain == D("54000")
    assert round(result.gross_annual_yield, 6) == D("0.064005")
    assert round(result.net_annual_yield, 6) == D("0.057605")
